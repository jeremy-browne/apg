import type { APIRoute } from "astro";
export { confirm as POST } from "../../directory/communityApi";

// Keep the token out of logs and third-party scripts. Email scanners cannot confirm by GET.
export const GET: APIRoute = () =>
  new Response(
    `<!doctype html><html lang="en-AU">
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Confirm request | Aussie Pilot Guide</title>
<style>body{max-width:32rem;margin:12vh auto;padding:1rem;font:1rem/1.6 system-ui;color:#102b46}button{padding:1rem;background:#102b46;color:white;border-radius:.5rem;font:inherit;cursor:pointer}</style>
<h1>Confirm your directory request</h1><p>Only confirm if you made this request on Aussie Pilot Guide.</p>
<button>Confirm request</button><p role="status"></p><a href="/find-a-dame">Back to the finder</a>
<script>
const token=location.hash.slice(1);
history.replaceState(null,"",location.pathname);
const button=document.querySelector("button");
button.onclick=async()=>{
  button.disabled=true;
  try {
    const response=await fetch(location.pathname,{method:"POST",body:token});
    document.querySelector("[role=status]").textContent=(await response.json()).message;
  } catch {document.querySelector("[role=status]").textContent="Please reopen the link in your email and try again."}
};
</script></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
