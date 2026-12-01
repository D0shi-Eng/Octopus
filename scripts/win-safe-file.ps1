# فتح بلا تتبع لرابط على ويندوز. ليس بديلاً عن مدقق Cloudflare، ولا يستخدم ReadAllText.
param(
  [Parameter(Mandatory = $true)][string]$Root,
  [Parameter(Mandatory = $true)][string]$PartsB64,
  [Parameter(Mandatory = $true)][int]$MaxBytes,
  [Parameter(Mandatory = $true)][ValidateSet('read', 'write')][string]$Mode
)
$ErrorActionPreference = 'Stop'
$partsJson = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($PartsB64))
$parsed = ConvertFrom-Json -InputObject $partsJson
$queue = New-Object System.Collections.Generic.List[string]
function Add-Part([object]$value) {
  if ($null -eq $value) { return }
  if ($value -is [System.Array]) {
    foreach ($item in $value) { Add-Part $item }
    return
  }
  $text = [string]$value
  if ($text.Length -gt 0) { [void]$script:queue.Add($text) }
}
Add-Part $parsed
$parts = $queue.ToArray()
if ($parts.Count -lt 1) { [Console]::Error.WriteLine('ESCAPE'); exit 5 }

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class OctopusSafeFile {
  const uint FILE_LIST_DIRECTORY = 0x0001;
  const uint FILE_READ_DATA = 0x0001;
  const uint FILE_WRITE_DATA = 0x0002;
  const uint FILE_APPEND_DATA = 0x0004;
  const uint FILE_READ_ATTRIBUTES = 0x0080;
  const uint FILE_TRAVERSE = 0x0020;
  const uint SYNCHRONIZE = 0x00100000;
  const uint FILE_SHARE_ALL = 0x7;
  const uint FILE_OPEN = 1;
  const uint FILE_CREATE = 2;
  const uint FILE_OVERWRITE = 4;
  const uint FILE_DIRECTORY_FILE = 0x00000001;
  const uint FILE_NON_DIRECTORY_FILE = 0x00000040;
  const uint FILE_SYNCHRONOUS_IO_NONALERT = 0x00000020;
  const uint FILE_OPEN_REPARSE_POINT = 0x00200000;
  const uint FILE_ATTRIBUTE_REPARSE_POINT = 0x400;
  const uint FILE_ATTRIBUTE_DIRECTORY = 0x10;
  const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;
  const uint FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000;
  const uint GENERIC_READ = 0x80000000;
  const uint GENERIC_WRITE = 0x40000000;
  const uint FILE_ATTRIBUTE_NORMAL = 0x80;
  const uint FILE_OPEN_FOR_BACKUP_INTENT = 0x00004000;
  const int FileAttributeTagInfo = 9;
  const uint FILE_TYPE_DISK = 1;

  [StructLayout(LayoutKind.Sequential)]
  struct UNICODE_STRING {
    public ushort Length;
    public ushort MaximumLength;
    public IntPtr Buffer;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct OBJECT_ATTRIBUTES {
    public int Length;
    public IntPtr RootDirectory;
    public IntPtr ObjectName;
    public uint Attributes;
    public IntPtr SecurityDescriptor;
    public IntPtr SecurityQualityOfService;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct IO_STATUS_BLOCK {
    public IntPtr Status;
    public IntPtr Information;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct FILE_ATTRIBUTE_TAG_INFO {
    public uint FileAttributes;
    public uint ReparseTag;
  }

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);

  [DllImport("ntdll.dll")]
  static extern int NtCreateFile(out IntPtr handle, uint access, ref OBJECT_ATTRIBUTES attributes, out IO_STATUS_BLOCK io, IntPtr allocation, uint fileAttributes, uint share, uint disposition, uint options, IntPtr ea, uint eaLength);

  [DllImport("ntdll.dll")]
  static extern int NtReadFile(IntPtr handle, IntPtr ev, IntPtr apc, IntPtr context, out IO_STATUS_BLOCK io, byte[] buffer, uint length, IntPtr offset, IntPtr key);

  [DllImport("ntdll.dll")]
  static extern int NtWriteFile(IntPtr handle, IntPtr ev, IntPtr apc, IntPtr context, out IO_STATUS_BLOCK io, byte[] buffer, uint length, IntPtr offset, IntPtr key);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool GetFileInformationByHandleEx(IntPtr handle, int cls, out FILE_ATTRIBUTE_TAG_INFO info, uint size);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool GetFileSizeEx(IntPtr handle, out long size);

  [DllImport("kernel32.dll")]
  static extern uint GetFileType(IntPtr handle);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern int SetFilePointer(IntPtr handle, int distance, IntPtr high, uint method);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool SetEndOfFile(IntPtr handle);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern uint GetFinalPathNameByHandle(IntPtr handle, StringBuilder path, uint size, uint flags);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateDirectoryW(string path, IntPtr security);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool WriteFile(IntPtr handle, byte[] buffer, uint count, out uint written, IntPtr overlapped);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool FlushFileBuffers(IntPtr handle);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CloseHandle(IntPtr handle);

  public static void Close(IntPtr handle) { CloseHandle(handle); }

  static int Missing(int status) {
    if (status == unchecked((int)0x8000002D)) return 2;
    return status == unchecked((int)0xC0000034) || status == unchecked((int)0xC000003A) ? 1 : 0;
  }

  public static IntPtr OpenRoot(string path) {
    IntPtr handle = CreateFileW(path, GENERIC_READ, FILE_SHARE_ALL, IntPtr.Zero, 3, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, IntPtr.Zero);
    if (handle == new IntPtr(-1)) {
      int error = Marshal.GetLastWin32Error();
      if (error == 2 || error == 3) throw new IOException("MISSING");
      throw new IOException("NT:" + error.ToString("X"));
    }
    if (IsReparse(handle)) { CloseHandle(handle); throw new IOException("SYMLINK"); }
    return handle;
  }

  static uint Attributes(IntPtr handle) {
    FILE_ATTRIBUTE_TAG_INFO info;
    if (!GetFileInformationByHandleEx(handle, FileAttributeTagInfo, out info, (uint)Marshal.SizeOf(typeof(FILE_ATTRIBUTE_TAG_INFO)))) {
      throw new IOException("NOTFILE");
    }
    return info.FileAttributes;
  }

  static bool IsReparse(IntPtr handle) {
    return (Attributes(handle) & FILE_ATTRIBUTE_REPARSE_POINT) != 0;
  }

  static string DosPath(IntPtr handle) {
    StringBuilder path = new StringBuilder(4096);
    uint length = GetFinalPathNameByHandle(handle, path, (uint)path.Capacity, 0);
    if (length == 0 || length >= path.Capacity) throw new IOException("NOTFILE");
    return path.ToString();
  }

  static IntPtr OpenChild(IntPtr parent, string name, bool directory, uint disposition, bool write) {
    byte[] encoded = Encoding.Unicode.GetBytes(name);
    IntPtr buffer = Marshal.AllocHGlobal(encoded.Length);
    Marshal.Copy(encoded, 0, buffer, encoded.Length);
    UNICODE_STRING unicode = new UNICODE_STRING { Length = (ushort)encoded.Length, MaximumLength = (ushort)encoded.Length, Buffer = buffer };
    IntPtr namePtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(UNICODE_STRING)));
    Marshal.StructureToPtr(unicode, namePtr, false);
    OBJECT_ATTRIBUTES attributes = new OBJECT_ATTRIBUTES {
      Length = Marshal.SizeOf(typeof(OBJECT_ATTRIBUTES)),
      RootDirectory = parent,
      ObjectName = namePtr,
      Attributes = 0x40
    };
    uint access = directory
      ? FILE_LIST_DIRECTORY | FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE
      : FILE_READ_DATA | FILE_READ_ATTRIBUTES | SYNCHRONIZE;
    if (write) access |= FILE_WRITE_DATA | FILE_APPEND_DATA;
    uint options = FILE_OPEN_REPARSE_POINT | FILE_OPEN_FOR_BACKUP_INTENT | FILE_SYNCHRONOUS_IO_NONALERT;
    if (!directory) options |= FILE_NON_DIRECTORY_FILE;
    IntPtr handle;
    IO_STATUS_BLOCK io;
    int status = NtCreateFile(out handle, access, ref attributes, out io, IntPtr.Zero, 0x80, FILE_SHARE_ALL, disposition, options, IntPtr.Zero, 0);
    Marshal.FreeHGlobal(buffer);
    Marshal.FreeHGlobal(namePtr);
    if (status < 0) {
      int kind = Missing(status);
      if (kind == 2) throw new IOException("SYMLINK");
      if (kind == 1) throw new IOException("MISSING");
      throw new IOException("NT:" + status.ToString("X8"));
    }
    if (IsReparse(handle)) { CloseHandle(handle); throw new IOException("SYMLINK"); }
    if (directory && (Attributes(handle) & FILE_ATTRIBUTE_DIRECTORY) == 0) { CloseHandle(handle); throw new IOException("NOTFILE"); }
    if (!directory && GetFileType(handle) != FILE_TYPE_DISK) { CloseHandle(handle); throw new IOException("NOTFILE"); }
    return handle;
  }

  public static byte[] Read(IntPtr root, string[] parts, int maxBytes) {
    IntPtr current = root;
    bool closeCurrent = false;
    try {
      for (int index = 0; index < parts.Length; index++) {
        bool last = index == parts.Length - 1;
        IntPtr next = OpenChild(current, parts[index], !last, FILE_OPEN, false);
        if (closeCurrent) CloseHandle(current);
        current = next;
        closeCurrent = true;
      }
      long size;
      if (!GetFileSizeEx(current, out size) || size > maxBytes) throw new IOException("TOOBIG");
      if (size < 0) throw new IOException("NOTFILE");
      byte[] data = new byte[size];
      int filled = 0;
      while (filled < data.Length) {
        byte[] chunk = new byte[Math.Min(65536, data.Length - filled)];
        IO_STATUS_BLOCK io;
        int status = NtReadFile(current, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, out io, chunk, (uint)chunk.Length, IntPtr.Zero, IntPtr.Zero);
        if (status < 0) throw new IOException("NT:" + status.ToString("X8"));
        int count = io.Information.ToInt32();
        if (count <= 0) break;
        Buffer.BlockCopy(chunk, 0, data, filled, count);
        filled += count;
        if (filled > maxBytes) throw new IOException("TOOBIG");
      }
      if (filled != data.Length) {
        byte[] exact = new byte[filled];
        Buffer.BlockCopy(data, 0, exact, 0, filled);
        return exact;
      }
      return data;
    } finally {
      if (closeCurrent && current != root) CloseHandle(current);
    }
  }

  static void EnsureDirectory(ref IntPtr current, ref bool closeCurrent, string name) {
    IntPtr next;
    try {
      next = OpenChild(current, name, true, FILE_OPEN, false);
    } catch (IOException error) {
      if (error.Message != "MISSING") throw;
      if (!CreateDirectoryW(DosPath(current) + "\\" + name, IntPtr.Zero)) {
        int win32 = Marshal.GetLastWin32Error();
        if (win32 != 183) throw new IOException("NT:" + win32.ToString("X"));
      }
      next = OpenChild(current, name, true, FILE_OPEN, false);
    }
    if (closeCurrent) CloseHandle(current);
    current = next;
    closeCurrent = true;
  }

  public static void Write(IntPtr root, string[] parts, byte[] data) {
    IntPtr current = root;
    bool closeCurrent = false;
    try {
      for (int index = 0; index < parts.Length - 1; index++) EnsureDirectory(ref current, ref closeCurrent, parts[index]);
      string leaf = parts[parts.Length - 1];
      try {
        IntPtr existing = OpenChild(current, leaf, false, FILE_OPEN, false);
        CloseHandle(existing);
      } catch (IOException error) {
        if (error.Message != "MISSING") throw;
      }
      IntPtr file = CreateFileW(
        DosPath(current) + "\\" + leaf,
        GENERIC_READ | GENERIC_WRITE,
        FILE_SHARE_ALL,
        IntPtr.Zero,
        2,
        FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT,
        IntPtr.Zero);
      if (file == new IntPtr(-1)) throw new IOException("NT:" + Marshal.GetLastWin32Error().ToString("X"));
      try {
        if (IsReparse(file)) throw new IOException("SYMLINK");
        uint written = 0;
        if (data.Length > 0 && (!WriteFile(file, data, (uint)data.Length, out written, IntPtr.Zero) || written != data.Length)) {
          throw new IOException("NOTWRITTEN");
        }
        if (!FlushFileBuffers(file)) throw new IOException("NOTWRITTEN");
      } finally {
        CloseHandle(file);
      }
      IntPtr check = OpenChild(current, leaf, false, FILE_OPEN, false);
      try {
        long size;
        if (!GetFileSizeEx(check, out size) || size != data.Length) throw new IOException("NOTWRITTEN");
      } finally {
        CloseHandle(check);
      }
    } finally {
      if (closeCurrent && current != root) CloseHandle(current);
    }
  }
}
'@ -Language CSharp

try {
  $rootHandle = [OctopusSafeFile]::OpenRoot($Root)
  try {
    $typed = [string[]]$parts
    if ($Mode -eq 'read') {
      $bytes = [OctopusSafeFile]::Read($rootHandle, $typed, $MaxBytes)
      $stdout = [Console]::OpenStandardOutput()
      $stdout.Write($bytes, 0, $bytes.Length)
      $stdout.Flush()
    } else {
      $stdin = [Console]::OpenStandardInput()
      $memory = New-Object System.IO.MemoryStream
      $stdin.CopyTo($memory)
      if ($memory.Length -gt $MaxBytes) { [Console]::Error.WriteLine('TOOBIG'); exit 4 }
      [OctopusSafeFile]::Write($rootHandle, $typed, $memory.ToArray())
    }
  } finally {
    [OctopusSafeFile]::Close($rootHandle)
  }
} catch {
  $current = $_.Exception
  while ($current.InnerException) { $current = $current.InnerException }
  $message = $current.Message
  if ($message -match 'SYMLINK|NOTFILE|TOOBIG|MISSING|ESCAPE|NOTWRITTEN|NT:') {
    [Console]::Error.WriteLine(($message -split '\s')[0])
  } else {
    [Console]::Error.WriteLine('NT')
  }
  exit 1
}
