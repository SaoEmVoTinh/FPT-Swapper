<#
.SYNOPSIS
    Clean up old Vercel deployments for fswapper while keeping the latest N deployments.
.DESCRIPTION
    By default runs in DRY-RUN mode (prints what would be kept/deleted without deleting anything).
    Pass -Execute to actually delete old deployments via `npx vercel remove`.
.EXAMPLE
    .\cleanup-vercel-deployments.ps1
    Preview which deployments would be deleted (keeps latest 5 preview + latest 5 production).
.EXAMPLE
    .\cleanup-vercel-deployments.ps1 -KeepPreview 3 -KeepProduction 5 -Execute
    Actually delete old deployments, keeping 3 newest preview and 5 newest production deployments.
#>
param(
    [string]$ProjectName = "fswapper",
    [int]$KeepPreview = 5,
    [int]$KeepProduction = 5,
    [switch]$PreviewOnly,
    [switch]$Execute
)

$ErrorActionPreference = "Stop"

function Get-VercelDeploymentUrls {
    param(
        [string]$Project,
        [string]$Environment
    )

    $urls = New-Object System.Collections.Generic.List[string]
    $nextToken = $null
    $page = 1

    while ($true) {
        $argsList = @("--yes", "vercel", "list", $Project, "--environment", $Environment)
        if ($nextToken) {
            $argsList += @("--next", $nextToken)
        }

        Write-Host ("Fetching {0} deployments (page {1})..." -f $Environment, $page) -ForegroundColor Cyan
        $output = & npx @argsList 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Error ("vercel list failed. Make sure you ran 'npx vercel login' first.`n" + ($output -join "`n"))
            exit 1
        }

        $text = $output -join "`n"
        $matches = [regex]::Matches($text, 'https://[^\s]+\.vercel\.app')
        foreach ($m in $matches) {
            if (-not $urls.Contains($m.Value)) {
                $urls.Add($m.Value)
            }
        }

        $nextMatch = [regex]::Match($text, '--next\s+(\d+)')
        if ($nextMatch.Success) {
            $nextToken = $nextMatch.Groups[1].Value
            $page++
        } else {
            break
        }
    }

    return $urls
}

function Remove-OldDeployments {
    param(
        [string]$Environment,
        [System.Collections.Generic.List[string]]$Urls,
        [int]$KeepCount,
        [bool]$DoExecute
    )

    $total = $Urls.Count
    Write-Host ""
    Write-Host ("=== {0}: found {1} deployment(s), keeping newest {2} ===" -f $Environment.ToUpper(), $total, $KeepCount) -ForegroundColor Yellow

    if ($total -le $KeepCount) {
        Write-Host "Nothing to delete." -ForegroundColor Green
        return
    }

    $toDelete = $Urls.GetRange($KeepCount, $total - $KeepCount)
    Write-Host ("Will delete {0} deployment(s)." -f $toDelete.Count) -ForegroundColor Magenta

    if (-not $DoExecute) {
        $toDelete | Select-Object -First 10 | ForEach-Object { Write-Host ("  [DRY-RUN] " + $_) }
        if ($toDelete.Count -gt 10) {
            Write-Host ("  ... and {0} more." -f ($toDelete.Count - 10))
        }
        return
    }

    $index = 0
    foreach ($url in $toDelete) {
        $index++
        Write-Host ("[{0}/{1}] Removing {2} ..." -f $index, $toDelete.Count, $url)
        & npx --yes vercel remove $url --yes
        if ($LASTEXITCODE -ne 0) {
            Write-Warning ("Failed to remove: " + $url)
        }
    }
}

$previewUrls = Get-VercelDeploymentUrls -Project $ProjectName -Environment "preview"
Remove-OldDeployments -Environment "preview" -Urls $previewUrls -KeepCount $KeepPreview -DoExecute $Execute.IsPresent

if (-not $PreviewOnly) {
    $prodUrls = Get-VercelDeploymentUrls -Project $ProjectName -Environment "production"
    Remove-OldDeployments -Environment "production" -Urls $prodUrls -KeepCount $KeepProduction -DoExecute $Execute.IsPresent
}

if (-not $Execute) {
    Write-Host ""
    Write-Host "DRY-RUN complete. No deployments were deleted." -ForegroundColor Green
    Write-Host "Run again with -Execute to actually delete them:" -ForegroundColor Green
    Write-Host "  .\cleanup-vercel-deployments.ps1 -Execute" -ForegroundColor White
}
