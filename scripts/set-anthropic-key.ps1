<#
.SYNOPSIS
  Puts a new Anthropic API key on the live site, from the clipboard, and redeploys.

.DESCRIPTION
  One click, no paste prompt: copy the key (from console.anthropic.com), then run
  this script. It never prints the key. Steps:
    1. read the key from the clipboard and check it looks like one
    2. check it works: GET /v1/models, then one tiny message (confirms credit)
    3. store it as ANTHROPIC_API_KEY on Vercel (production, as a Secret)
    4. redeploy the current production deployment so the new key is live
  Nothing is changed if step 1 or 2 fails.

  Everything on the Anthropic side lives in this repo (prompts, tools, rules);
  the account only holds the key and the credit, so a key swap is the whole move.

.PARAMETER MissionControl
  Also store the key on Mission Control (Railway), whose bots (Theot's replies,
  lead feedback) run on the same account. The variable is set without a
  redeploy there: Mission Control's disk needs a backup before each deploy.

.PARAMETER Check
  Only run steps 1 and 2. Nothing is stored or deployed.

.PARAMETER TestValue
  Use this string instead of the clipboard (for testing the script itself).
#>
[CmdletBinding()]
param(
  [switch]$MissionControl,
  [switch]$Check,
  [string]$TestValue
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

function Fail($msg) { Write-Host "STOP: $msg" -ForegroundColor Red; exit 1 }

# 1. The key, from the clipboard. Never echo it.
$raw = if ($TestValue) { $TestValue } else { (Get-Clipboard -Raw) }
$raw = ($raw ?? '').Trim()
if (-not $raw) { Fail 'the clipboard is empty. Copy the new key first, then run this again.' }
# The key may sit inside a longer copied text (a whole chat message): take the first key-shaped token.
$m = [regex]::Match($raw, 'sk-ant-[A-Za-z0-9_-]{20,}')
if (-not $m.Success) {
  Fail ("the clipboard does not hold an Anthropic key (it should contain a token starting with sk-ant-). Length seen: {0}." -f $raw.Length)
}
$key = $m.Value
Write-Host ("key read from clipboard: sk-ant-...{0} ({1} chars)" -f $key.Substring($key.Length - 4), $key.Length)

# 2. Does it work? GET /v1/models is free; the message confirms there is credit.
$headers = @{ 'x-api-key' = $key; 'anthropic-version' = '2023-06-01'; 'content-type' = 'application/json' }
try {
  $models = Invoke-RestMethod -Method Get -Uri 'https://api.anthropic.com/v1/models?limit=5' -Headers $headers -TimeoutSec 30
  Write-Host ("key accepted: the account lists {0}+ models" -f @($models.data).Count) -ForegroundColor Green
} catch {
  $code = $_.Exception.Response.StatusCode.value__
  Fail "Anthropic refused the key (HTTP $code). Nothing changed. Check it is an API key from the NEW account."
}
try {
  $body = @{ model = 'claude-haiku-5-5'; max_tokens = 5; messages = @(@{ role = 'user'; content = 'hi' }) } | ConvertTo-Json -Depth 5 -Compress
  $r = Invoke-RestMethod -Method Post -Uri 'https://api.anthropic.com/v1/messages' -Headers $headers -Body $body -TimeoutSec 60
  Write-Host ("credit works: a 5-token test reply came back from {0}" -f $r.model) -ForegroundColor Green
} catch {
  $detail = ''
  try { $detail = ($_.ErrorDetails.Message | ConvertFrom-Json).error.message } catch { $detail = $_.Exception.Message }
  Fail "the key is valid but a test message failed: $detail. Nothing changed."
}

if ($Check) { Write-Host 'Check only: nothing stored, nothing deployed.'; exit 0 }

# 3. Store it on Vercel (production). --force replaces the old value.
Write-Host 'storing ANTHROPIC_API_KEY on Vercel (production)...'
$key | vercel env add ANTHROPIC_API_KEY production --force --sensitive 2>&1 | ForEach-Object { "$_" -replace 'sk-ant-[A-Za-z0-9_-]+', 'sk-ant-<hidden>' }
if ($LASTEXITCODE -ne 0) { Fail 'vercel env add failed (see above). The old key may still be in place.' }

# 4. Redeploy the current production deployment so the new key is picked up.
$prod = (vercel ls --prod 2>$null | Select-String -Pattern 'https://\S+' | Select-Object -First 1).Matches.Value
if (-not $prod) { Fail 'could not find the current production deployment. Run: vercel redeploy <url>' }
Write-Host "redeploying $prod ..."
vercel redeploy $prod 2>&1 | ForEach-Object { "$_" }
if ($LASTEXITCODE -ne 0) { Fail 'redeploy failed (see above). The key is stored; run: vercel redeploy <url>' }

$home_ = (Invoke-WebRequest -Uri 'https://topcashcellular.com/' -UseBasicParsing -TimeoutSec 60).StatusCode
Write-Host "site answers: $home_" -ForegroundColor Green

# 5. Mission Control (Railway): same key, no redeploy from here.
if ($MissionControl) {
  $mc = Join-Path (Split-Path -Parent $repo) 'mission-control'
  if (-not (Test-Path $mc)) { Fail "Mission Control repo not found at $mc; the site is done, Mission Control is not." }
  Write-Host 'storing ANTHROPIC_API_KEY on Mission Control (Railway), without a redeploy...'
  Push-Location $mc
  try {
    railway variables --set "ANTHROPIC_API_KEY=$key" --skip-deploys 2>&1 | ForEach-Object { "$_" -replace 'sk-ant-[A-Za-z0-9_-]+', 'sk-ant-<hidden>' }
    if ($LASTEXITCODE -ne 0) { Fail 'railway variables failed (see above). The site is done; Mission Control still has the old key.' }
  } finally { Pop-Location }
  Write-Host 'Mission Control has the new key staged; it takes effect on its next deploy (back up /data first).' -ForegroundColor Green
}

Write-Host 'Done. The new key is live on the site. Send the page one Messenger message to see the AI answer, then rotate the key and run this again.' -ForegroundColor Green
