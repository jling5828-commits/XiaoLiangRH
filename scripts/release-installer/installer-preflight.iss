// Shared by both installer generators. Never clean an arbitrary path supplied to Setup.
function IsNormalPath(Value: String): Boolean;
var
  Item: TFindRec;
  Parent: String;
begin
  Result := False;
  Value := RemoveBackslashUnlessRoot(Value);
  if (Length(Value) < 3) or (Copy(Value, 2, 2) <> ':\') then Exit;
  while Length(Value) > 3 do
  begin
    if not FindFirst(Value, Item) then Exit;
    FindClose(Item);
    if (Item.Attributes and FILE_ATTRIBUTE_REPARSE_POINT) <> 0 then Exit;
    Parent := ExtractFileDir(Value);
    if Length(Parent) >= Length(Value) then Exit;
    Value := Parent;
  end;
  Result := True;
end;

function IsNormalTree(DirPath: String): Boolean;
var
  Item: TFindRec;
begin
  Result := False;
  if not FindFirst(AddBackslash(DirPath) + '*', Item) then Exit;
  try
    repeat
      if (Item.Name <> '.') and (Item.Name <> '..') then
      begin
        if (Item.Attributes and FILE_ATTRIBUTE_REPARSE_POINT) <> 0 then Exit;
        if (Item.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then
          if not IsNormalTree(AddBackslash(DirPath) + Item.Name) then Exit;
      end;
    until not FindNext(Item);
  finally
    FindClose(Item);
  end;
  Result := True;
end;

function IsXiaoLiangRhFolderName(FolderName: String): Boolean;
var
  VersionText: String;
  I, Digits, Dots: Integer;
begin
  Result := CompareText(FolderName, 'XiaoLiangRH') = 0;
  if Result then Exit;
  if CompareText(Copy(FolderName, 1, Length('XiaoLiangRH-')), 'XiaoLiangRH-') <> 0 then Exit;
  VersionText := Copy(FolderName, Length('XiaoLiangRH-') + 1, Length(FolderName));
  Dots := 0;
  Digits := 0;
  for I := 1 to Length(VersionText) do
  begin
    if VersionText[I] = '.' then
    begin
      if Digits = 0 then Exit;
      Dots := Dots + 1;
      Digits := 0;
    end
    else
    begin
      if Pos(VersionText[I], '0123456789') = 0 then Exit;
      Digits := Digits + 1;
    end;
  end;
  Result := (Dots = 2) and (Digits > 0);
end;

function IsXiaoLiangRhPluginDir(DirPath: String): Boolean;
var
  Lines: TArrayOfString;
  I: Integer;
  Line: String;
  HasId, HasPanel: Boolean;
begin
  Result := False;
  if not IsNormalPath(DirPath) then Exit;
  if not IsNormalTree(DirPath) then Exit;
  if not LoadStringsFromFile(AddBackslash(DirPath) + 'manifest.json', Lines) then Exit;
  HasId := False;
  HasPanel := False;
  for I := 0 to GetArrayLength(Lines) - 1 do
  begin
    Line := Trim(Lines[I]);
    StringChangeEx(Line, ' ', '', True);
    StringChangeEx(Line, #9, '', True);
    if (Line = '"id":"XiaoLiangRH",') or (Line = '"id":"XiaoLiangRH"') then HasId := True;
    if (Line = '"id":"xiaoliangRhPanel",') or (Line = '"id":"xiaoliangRhPanel"') then HasPanel := True;
  end;
  Result := HasId and HasPanel;
end;

function PluginTargetProblem(): String;
var
  Target, ParentDir, PhotoshopExe: String;
  Item: TFindRec;
begin
  Target := RemoveBackslashUnlessRoot(ExpandConstant('{app}'));
  ParentDir := ExtractFileDir(Target);
  PhotoshopExe := AddBackslash(ExtractFileDir(ParentDir)) + 'Photoshop.exe';
  Result := '请选择有效的 Photoshop 安装目录下的 Plug-ins\{#MyPluginDirName}，不要选择根目录或链接目录。';
  if CompareText(ExtractFileName(Target), '{#MyPluginDirName}') <> 0 then Exit;
  if CompareText(ExtractFileName(ParentDir), 'Plug-ins') <> 0 then Exit;
  if not DirExists(ParentDir) or not IsNormalPath(ParentDir) then Exit;
  if not FileExists(PhotoshopExe) or not IsNormalPath(PhotoshopExe) then Exit;
  if FindFirst(Target, Item) then
  begin
    FindClose(Item);
    Result := '现有目标不是可验证的小梁RH 插件目录。请先核实位置并备份，安装已停止。';
    if (Item.Attributes and FILE_ATTRIBUTE_REPARSE_POINT) <> 0 then Exit;
    if not DirExists(Target) or not IsXiaoLiangRhPluginDir(Target) then Exit;
  end;
  Result := '';
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := PluginTargetProblem();
end;

// Keep old files outside the scanned Plug-ins/External tree, including unrecognized user files.
procedure RetirePluginDir(Candidate, StorageRoot: String);
var
  BackupDir, Base, Destination: String;
  Counter: Integer;
begin
  if not IsXiaoLiangRhFolderName(ExtractFileName(Candidate)) or not IsXiaoLiangRhPluginDir(Candidate) then
    RaiseException('旧插件目录无法确认，已停止：' + Candidate);
  BackupDir := AddBackslash(StorageRoot) + '.XiaoLiangRH-install-backups';
  if not IsNormalPath(StorageRoot) then RaiseException('备份位置无法确认：' + StorageRoot);
  if not ForceDirectories(BackupDir) or not IsNormalPath(BackupDir) then
    RaiseException('无法准备备份目录：' + BackupDir);
  Base := AddBackslash(BackupDir) + ExtractFileName(Candidate) + '-' + GetDateTimeString('yyyymmdd-hhnnss', '-', '-');
  Destination := Base;
  Counter := 0;
  while FileOrDirExists(Destination) do
  begin
    Counter := Counter + 1;
    Destination := Base + '-' + IntToStr(Counter);
  end;
  if not RenameFile(Candidate, Destination) then
    RaiseException('无法备份旧插件，请关闭 Photoshop 后重试：' + Candidate);
  Log('Previous plugin retained at ' + Destination);
end;
