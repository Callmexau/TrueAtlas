; Script Inno Setup optionnel pour compiler Atlas-Setup.exe depuis dist\atlas-mvp
[Setup]
AppId={{8E3C6F2A-7B4F-4E91-9A24-6C1E2B50F39A}
AppName=Atlas — Assistant Stratégique
AppVersion=1.0.4-mvp
AppPublisher=Exaucé Jackson L.
DefaultDirName={localappdata}\Atlas\app
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=Atlas-Setup
SetupIconFile=atlas.ico
UninstallDisplayIcon={localappdata}\Atlas\app\installer\atlas.ico
LicenseFile=..\legal\LICENSE-MVP-INSTALLER.txt
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern

[Files]
Source: "..\dist\atlas-mvp\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[UninstallDelete]
Type: files; Name: "{userdesktop}\Atlas.lnk"
Type: filesandordirs; Name: "{userprograms}\Atlas"

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer\Install-Atlas.ps1"" -AcceptTerms"; StatusMsg: "Installation du moteur et des bibliothèques Atlas..."; Flags: waituntilterminated

