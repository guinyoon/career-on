$ErrorActionPreference = 'Stop'
$LabRoot = Split-Path -Parent $PSScriptRoot
$RepoRoot = (Resolve-Path (Join-Path $LabRoot '..\..')).Path
Set-Location $LabRoot

$CpuPython = Join-Path $LabRoot '.venv\Scripts\python.exe'
$XpuPython = Join-Path $LabRoot '.venv-xpu\Scripts\python.exe'
foreach ($python in @($CpuPython, $XpuPython)) {
    if (-not (Test-Path $python)) { throw "Missing isolated interpreter: $python" }
}

Write-Host '== Compile source =='
& $CpuPython -m compileall -q (Join-Path $LabRoot 'cheonsang_llm') (Join-Path $LabRoot 'scripts')
if ($LASTEXITCODE -ne 0) { throw 'Python compilation failed' }

Write-Host '== CPU environment unit tests =='
& $CpuPython -m unittest discover -s tests -v
if ($LASTEXITCODE -ne 0) { throw 'CPU environment tests failed' }

Write-Host '== XPU environment unit tests =='
& $XpuPython -m unittest discover -s tests -v
if ($LASTEXITCODE -ne 0) { throw 'XPU environment tests failed' }

Write-Host '== Intel XPU availability =='
& $XpuPython (Join-Path $LabRoot 'scripts\probe_xpu.py')
if ($LASTEXITCODE -ne 0) { throw 'Intel XPU probe failed' }

Write-Host '== Verify recorded cross-device evidence =='
foreach ($runName in @('xpu-smoke-v4', 'xpu-bpe-smoke-v1')) {
    $cpuXpuPath = Join-Path $LabRoot "runs\cpu-xpu-parity-$runName.json"
    $cpuXpu = Get-Content $cpuXpuPath -Raw | ConvertFrom-Json
    if ($cpuXpu.status -ne 'PASS' -or -not $cpuXpu.generation.exact_token_match) {
        throw "CPU/XPU parity evidence is missing or not passing: $runName"
    }
    $openVinoPath = Join-Path $LabRoot "runs\openvino-parity-$runName.json"
    $openVino = Get-Content $openVinoPath -Raw | ConvertFrom-Json
    foreach ($device in @('CPU', 'GPU', 'NPU')) {
        if ($openVino.devices.$device.status -ne 'PASS') {
            throw "OpenVINO $device parity evidence is missing or not passing: $runName"
        }
    }
}
& $CpuPython (Join-Path $LabRoot 'scripts\verify_run_artifacts.py') 'cpu-smoke-v4' 'xpu-smoke-v4' 'xpu-bpe-smoke-v1'
if ($LASTEXITCODE -ne 0) { throw 'Training reports or checkpoint integrity verification failed' }

Write-Host '== Verify byte/BPE benchmark provenance, IDs, hashes and score reports =='
& $CpuPython (Join-Path $LabRoot 'scripts\verify_benchmark_artifacts.py')
if ($LASTEXITCODE -ne 0) { throw 'Byte/BPE benchmark artifact verification failed' }

Write-Host '== Verify private environments and runs are ignored by Git =='
git -C $RepoRoot check-ignore -q --no-index 'research/cheonsang-llm/.venv-xpu/Scripts/python.exe'
if ($LASTEXITCODE -ne 0) { throw '.venv-xpu is not ignored by Git' }
git -C $RepoRoot check-ignore -q --no-index 'research/cheonsang-llm/runs/xpu-smoke-v4/model.pt'
if ($LASTEXITCODE -ne 0) { throw 'run checkpoints are not ignored by Git' }
git -C $RepoRoot check-ignore -q --no-index 'research/cheonsang-llm/runs/xpu-bpe-smoke-v1/model.pt'
if ($LASTEXITCODE -ne 0) { throw 'BPE run checkpoints are not ignored by Git' }
git -C $RepoRoot check-ignore -q --no-index 'research/cheonsang-llm/runs/xpu-bpe-smoke-v1-v2b-predictions.jsonl'
if ($LASTEXITCODE -ne 0) { throw 'BPE benchmark predictions are not ignored by Git' }
git -C $RepoRoot check-ignore -q --no-index 'research/cheonsang-llm/runs/xpu-smoke-v4-v2b-predictions.jsonl'
if ($LASTEXITCODE -ne 0) { throw 'Byte benchmark predictions are not ignored by Git' }
git -C $RepoRoot check-ignore -q --no-index 'research/cheonsang-llm/runs/benchmark-cheonsang-tiny-bpe-v1-v2b.json'
if ($LASTEXITCODE -ne 0) { throw 'BPE benchmark score reports are not ignored by Git' }
git -C $RepoRoot check-ignore -q --no-index 'research/cheonsang-llm/runs/benchmark-cheonsang-tiny-byte-v4-v2b.json'
if ($LASTEXITCODE -ne 0) { throw 'Byte benchmark score reports are not ignored by Git' }

Write-Host ''
Write-Host 'VERIFICATION=PASS'
Write-Host 'CPU/XPU tests, Intel Arc availability, CPU/XPU and OpenVINO parity, checkpoint integrity, byte/BPE benchmark provenance and Git ignore rules verified.'
Write-Host 'No model training, model download, external API call, deployment or company action was triggered by this verification script.'
