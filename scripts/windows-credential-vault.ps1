$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json -AsHashtable
$target = [string]$payload.target
if ($target -notmatch '^GUINYOON/(principal|test)/[A-Za-z0-9_-]{1,80}$') { throw 'invalid credential target' }

if (-not ('GuinyoonCredentialNative' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
namespace Guinyoon {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct CREDENTIAL {
    public UInt32 Flags;
    public UInt32 Type;
    public string TargetName;
    public string Comment;
    public FILETIME LastWritten;
    public UInt32 CredentialBlobSize;
    public IntPtr CredentialBlob;
    public UInt32 Persist;
    public UInt32 AttributeCount;
    public IntPtr Attributes;
    public string TargetAlias;
    public string UserName;
  }
  public static class Native {
    [DllImport("advapi32.dll", EntryPoint="CredWriteW", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredWrite(ref CREDENTIAL credential, UInt32 flags);
    [DllImport("advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential);
    [DllImport("advapi32.dll", EntryPoint="CredDeleteW", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredDelete(string target, UInt32 type, UInt32 flags);
    [DllImport("advapi32.dll", SetLastError=false)]
    public static extern void CredFree(IntPtr buffer);
  }
}
'@
}

switch ([string]$payload.action) {
  'put' {
    $bytes = [Convert]::FromBase64String([string]$payload.secretBase64)
    $secret = [System.Text.Encoding]::UTF8.GetString($bytes)
    if ($secret -notmatch '^[A-Za-z0-9_-]{43}$' -or $bytes.Length -gt 5120) { throw 'invalid opaque token format' }
    $blob = [Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
    try {
      [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $blob, $bytes.Length)
      $credential = [Guinyoon.CREDENTIAL]::new()
      $credential.Type = 1
      $credential.TargetName = $target
      $credential.Comment = 'GUINYOON local service identity; managed by Credential Manager'
      $credential.CredentialBlobSize = [uint32]$bytes.Length
      $credential.CredentialBlob = $blob
      $credential.Persist = 2
      $credential.UserName = 'GUINYOON'
      if (-not [Guinyoon.Native]::CredWrite([ref]$credential, 0)) { throw ('CredWrite failed: '+[Runtime.InteropServices.Marshal]::GetLastWin32Error()) }
      @{ ok=$true; action='put' } | ConvertTo-Json -Compress
    } finally {
      [Runtime.InteropServices.Marshal]::Copy([byte[]]::new($bytes.Length), 0, $blob, $bytes.Length)
      [Runtime.InteropServices.Marshal]::FreeHGlobal($blob)
      [Array]::Clear($bytes, 0, $bytes.Length)
      $secret = $null
    }
  }
  'get' {
    [IntPtr]$pointer = [IntPtr]::Zero
    if (-not [Guinyoon.Native]::CredRead($target, 1, 0, [ref]$pointer)) {
      $errorCode = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
      if ($errorCode -eq 1168) { @{ ok=$true; found=$false } | ConvertTo-Json -Compress; exit 0 }
      throw ('CredRead failed: '+$errorCode)
    }
    try {
      $credential = [Runtime.InteropServices.Marshal]::PtrToStructure($pointer, [type][Guinyoon.CREDENTIAL])
      if ($credential.CredentialBlobSize -lt 1 -or $credential.CredentialBlobSize -gt 5120) { throw 'invalid credential blob size' }
      $bytes = [byte[]]::new([int]$credential.CredentialBlobSize)
      [Runtime.InteropServices.Marshal]::Copy($credential.CredentialBlob, $bytes, 0, $bytes.Length)
      $secret = [System.Text.Encoding]::UTF8.GetString($bytes)
      if ($secret -notmatch '^[A-Za-z0-9_-]{43}$') { throw 'invalid stored token format' }
      @{ ok=$true; found=$true; secretBase64=[Convert]::ToBase64String($bytes) } | ConvertTo-Json -Compress
      [Array]::Clear($bytes, 0, $bytes.Length)
      $secret = $null
    } finally {
      [Guinyoon.Native]::CredFree($pointer)
    }
  }
  'delete' {
    if ([Guinyoon.Native]::CredDelete($target, 1, 0)) { @{ ok=$true; removed=$true } | ConvertTo-Json -Compress }
    else {
      $errorCode = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
      if ($errorCode -eq 1168) { @{ ok=$true; removed=$false } | ConvertTo-Json -Compress }
      else { throw ('CredDelete failed: '+$errorCode) }
    }
  }
  default { throw 'unsupported credential action' }
}
