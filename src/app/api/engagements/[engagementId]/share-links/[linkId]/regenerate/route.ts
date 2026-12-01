import { route } from "@/server/http";
import { shareLinkInput } from "@/server/share/input";
import { regenerateShareLink } from "@/server/share/service";

export const dynamic = "force-dynamic";

// Revokes the link and returns a new one. The response holds the new token;
// it is shown once and never stored.
export const POST = route<{ engagementId: string; linkId: string }>(
  async (session, request, params) => {
    const { expiresInDays } = shareLinkInput.parse(await request.json());
    return regenerateShareLink(
      session,
      params.engagementId,
      params.linkId,
      expiresInDays,
    );
  },
  201,
);
