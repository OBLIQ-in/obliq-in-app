import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { WorkspaceData } from "@/types/workspace";
import type { FirmSession } from "../auth/session";
import { getDb } from "../db/client";
import {
  activity,
  clients,
  documents,
  firms,
  firmMembers,
  invoices,
  projects,
  timeEntries,
  users,
} from "../db/schema";
import { clientTaken, projectTaken } from "@/lib/workspace-error";
import { recordAudit } from "../audit";
import {
  ConflictError,
  InputError,
  uniqueViolation,
  type Transaction,
} from "../errors";
import type { RecordInput } from "./input";
import { toActivityItem, toISODate } from "./mappers";
import { buildTrackedHours } from "@/lib/tracked-hours";
// Every query is scoped to the session's firm. Never take a firm ID from the
// request body.
export async function loadWorkspace(
  session: FirmSession,
  now = new Date(),
): Promise<WorkspaceData> {
  const db = getDb();
  const { firmId } = session;

  const [
    rawClientRows,
    projectRows,
    invoiceRows,
    documentRows,
    activityRows,
    teamRows,
    entryRows,
    firmRows,
    clientProjectCounts,
  ] = await Promise.all([
    db
      .select({
        id: clients.id,
        name: clients.name,
        contact: clients.contact,
        email: clients.email,
        status: clients.status,
      })
      .from(clients)
      .where(eq(clients.firmId, firmId))
      .orderBy(desc(clients.createdAt)),
    db
      .select({
        id: projects.id,
        name: projects.name,
        client: clients.name,
        status: projects.status,
        progress: projects.progress,
        due: projects.due,
        lead: projects.lead,
        category: projects.category,
      })
      .from(projects)
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .where(eq(projects.firmId, firmId))
      .orderBy(desc(projects.createdAt)),
    db
      .select({
        id: invoices.id,
        client: clients.name,
        amount: invoices.amount,
        due: invoices.due,
        status: invoices.status,
        description: invoices.description,
      })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .where(eq(invoices.firmId, firmId))
      .orderBy(desc(invoices.createdAt)),
    db
      .select({
        id: documents.id,
        title: documents.title,
        client: clients.name,
        type: documents.type,
        updated: documents.updatedAt,
        status: documents.status,
      })
      .from(documents)
      .innerJoin(clients, eq(clients.id, documents.clientId))
      .where(eq(documents.firmId, firmId))
      .orderBy(desc(documents.createdAt)),
    db
      .select({
        id: activity.id,
        userId: activity.userId,
        person: users.name,
        action: activity.action,
        subject: activity.subject,
        type: activity.type,
        createdAt: activity.createdAt,
      })
      .from(activity)
      .leftJoin(users, eq(users.id, activity.userId))
      .where(eq(activity.firmId, firmId))
      .orderBy(desc(activity.createdAt))
      .limit(50),
    db
      .select({
        id: users.id,
        name: users.name,
        role: firmMembers.role,
      })
      .from(firmMembers)
      .innerJoin(users, eq(users.id, firmMembers.userId))
      .where(eq(firmMembers.firmId, firmId))
      .orderBy(asc(firmMembers.joinedAt)),
    db
      .select({
        id: timeEntries.id,
        date: timeEntries.date,
        project: projects.name,
        seconds: timeEntries.seconds,
      })
      .from(timeEntries)
      .innerJoin(projects, eq(projects.id, timeEntries.projectId))
      .where(eq(timeEntries.firmId, firmId))
      .orderBy(desc(timeEntries.createdAt)),
    db
      .select({ syntheticData: firms.isSynthetic })
      .from(firms)
      .where(eq(firms.id, firmId))
      .limit(1),
    // Pre-aggregate project counts to avoid N+1 queries — one GROUP BY
    // instead of one correlated subquery per client row.
    db
      .select({
        clientId: projects.clientId,
        count: sql<number>`count(*)::int`,
      })
      .from(projects)
      .where(eq(projects.firmId, firmId))
      .groupBy(projects.clientId),
  ]);

  const firm = firmRows[0];
  if (!firm) throw new Error("Firm not found for workspace session");

  const projectCountMap = new Map(
    clientProjectCounts.map((row) => [row.clientId, row.count]),
  );
  const clientRows = rawClientRows.map((row) => ({
    ...row,
    projects: projectCountMap.get(row.id) ?? 0,
  }));
  return {
    clients: clientRows,
    projects: projectRows,
    invoices: invoiceRows.map(({ description, ...row }) =>
      description === null ? row : { ...row, description },
    ),
    documents: documentRows.map((row) => ({
      ...row,
      updated: toISODate(row.updated),
    })),
    activity: activityRows.map((row) =>
      toActivityItem(row, session.userId, now),
    ),
    team: teamRows.map((row) => ({
      ...row,
      role: {
        owner: "Owner",
        reviewer: "Reviewer / Senior",
        article_assistant: "Article / Preparer",
      }[row.role],
    })),
    entries: entryRows,
    ...buildTrackedHours(entryRows, now),
    syntheticData: firm.syntheticData,
  };
}

export async function createRecord(session: FirmSession, input: RecordInput) {
  try {
    await insertRecord(session, input);
  } catch (error) {
    const index = uniqueViolation(error);
    if (index === "clients_firm_name_idx")
      throw new ConflictError(clientTaken(input.values.title));
    if (index === "projects_client_name_idx" && input.kind === "project")
      throw new ConflictError(
        projectTaken(input.values.title, await clientName(input.values)),
      );
    throw error;
  }
  return loadWorkspace(session);
}

async function insertRecord(session: FirmSession, input: RecordInput) {
  const { firmId, userId } = session;
  await getDb().transaction(async (tx) => {
    const log = (action: string, subject: string) =>
      tx.insert(activity).values({ firmId, userId, action, subject });
    if (input.kind === "client") {
      const { title, contact, email } = input.values;
      const [client] = await tx
        .insert(clients)
        .values({ firmId, name: title, contact, email })
        .returning({ id: clients.id });
      await log("added a client", title);
      await recordAudit(tx, session, {
        action: "client.created",
        entityType: "client",
        entityId: client.id,
        details: { name: title },
      });
      return;
    }
    const client = await findClient(tx, firmId, input.values.clientId);
    const clientId = client.id;
    if (input.kind === "project") {
      const { title, due } = input.values;
      await tx.insert(projects).values({
        firmId,
        clientId,
        name: title,
        due,
        lead: initials(session.name),
      });
      await log("created a project", title);
    } else if (input.kind === "invoice") {
      const { title, amount, due } = input.values;
      await tx
        .insert(invoices)
        .values({ firmId, clientId, description: title, amount, due });
      await log("saved an invoice draft for", client.name);
    } else {
      await tx.insert(documents).values({
        firmId,
        clientId,
        title: input.values.title,
        type: documentTypes[input.kind],
      });
      await log(`created a ${input.kind} for`, client.name);
    }
  });
}

export async function saveTime(
  session: FirmSession,
  input: { projectId: string; seconds: number },
) {
  const { firmId, userId } = session;
  await getDb().transaction(async (tx) => {
    const [project] = await tx
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(
        and(eq(projects.firmId, firmId), eq(projects.id, input.projectId)),
      );
    if (!project) throw new InputError("Unknown project");
    await tx.insert(timeEntries).values({
      firmId,
      userId,
      projectId: project.id,
      date: toISODate(new Date()),
      seconds: input.seconds,
    });
    await tx.insert(activity).values({
      firmId,
      userId,
      action: "recorded time on",
      subject: project.name,
    });
  });
  return loadWorkspace(session);
}

const documentTypes = {
  proposal: "Proposal",
  contract: "Contract",
  form: "Form",
} as const;

// An ID from another firm is treated the same as one that doesn't exist.
async function findClient(tx: Transaction, firmId: string, id: string) {
  const [client] = await tx
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(eq(clients.firmId, firmId), eq(clients.id, id)));
  if (!client) throw new InputError("Unknown client");
  return client;
}

async function clientName(values: { clientId: string }) {
  const [client] = await getDb()
    .select({ name: clients.name })
    .from(clients)
    .where(eq(clients.id, values.clientId));
  return client?.name ?? "This client";
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}
