export function GET(): Response {
  return new Response(null, {
    status: 308,
    headers: {
      "Cache-Control": "public, max-age=86400",
      Location: "/icon.svg",
    },
  });
}
