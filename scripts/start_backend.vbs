Option Explicit

Dim fso, shell, root, pythonw, launcher

Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
pythonw = root & "\.venv\Scripts\pythonw.exe"
launcher = root & "\scripts\start_hidden.pyw"

If Not fso.FileExists(pythonw) Then
    WScript.Echo "Missing " & pythonw & vbCrLf & "Run scripts\setup.bat first."
    WScript.Quit 1
End If

Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = root
shell.Run """" & pythonw & """ """ & launcher & """", 0, False
