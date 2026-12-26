import { directory } from "../../directory/store";
import { published } from "../../directory/db";
export async function GET() {
  if (!published()) return new Response(null, { status: 404 });
  return Response.json(await directory(), {
    headers: {
      "Cache-Control": "public, max-age=120",
      "X-Robots-Tag": "noindex",
      Link: '</find-a-dame/about>; rel="describedby", <https://cdla.dev/permissive-2-0/>; rel="related"; title="Overture Places licence"',
    },
  });
}
