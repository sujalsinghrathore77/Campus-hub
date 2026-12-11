import {accounts} from "./fixtures";
const styles = `<style>
@font-face{font-family:PreviewSans;src:url("/fonts/dm-sans-latin.woff2")}
.preview-workspace,.preview-drawer,.preview-bar{font-family:PreviewSans,system-ui,sans-serif;color:#101216}
.preview-workspace{background:#f4f3ef;margin:0}.preview-workspace main{max-width:390px;margin:32px auto;padding:20px}
.preview-workspace h1,.preview-drawer h2{margin:0 0 14px;font-size:24px}
.preview-accounts{display:grid;gap:6px}.preview-accounts button,.preview-reset button,.preview-close{cursor:pointer;border:1px solid #dedbd4;border-radius:14px;background:white;color:#101216;padding:10px 14px;font:inherit;min-height:44px;text-align:left}
.preview-accounts button strong,.preview-accounts button span{display:block}.preview-accounts button span{font-size:13px;color:#545966}
.preview-bar{position:sticky;top:0;z-index:20;padding:6px;background:#eaf6c9;text-align:center;font-size:12px}
.preview-bar button{border:0;background:transparent;color:#382ccb;text-decoration:underline;cursor:pointer;font:inherit}
.preview-drawer{box-sizing:border-box;position:fixed;margin:0 0 0 auto;inset:0 0 0 auto;max-height:100dvh;height:100dvh;width:min(380px,100vw);border:0;padding:20px;background:#f4f3ef;overflow:auto}
.preview-drawer::backdrop{background:#10121680}.preview-close{float:right}.preview-reset{margin-top:14px}
</style>`;
const choices = `<form class="preview-accounts" method="post" action="/__preview/session">${accounts.map(([key,name,role])=>`<button name="user" value="${key}"><strong>${role}</strong> <span>${name}</span></button>`).join("")}</form>
<form class="preview-reset" method="post" action="/__preview/reset" onsubmit="return confirm('Reset all Preview College records and sessions?')"><button name="confirm" value="reset-preview">Reset preview data</button></form>`;
export const previewBar = styles + `<aside class="preview-bar" data-preview-workspace>Preview mode: fixture accounts, not secure · <button type="button" aria-haspopup="dialog" onclick="document.getElementById('preview-identities').showModal()">Preview as</button></aside>
<dialog class="preview-drawer" id="preview-identities" aria-labelledby="preview-title"><form method="dialog"><button class="preview-close">Close</button></form><h2 id="preview-title">Preview as</h2>${choices}</dialog>`;
export const workspaceHtml=`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview College</title><body class="preview-workspace">${previewBar}<main><h1>Preview College</h1><a href="/preview-status">Preview status</a><h2>Preview as</h2>${choices}</main></body></html>`;
