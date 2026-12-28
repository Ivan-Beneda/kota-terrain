using UnrealBuildTool;

public class KotaReaderEditorTarget : TargetRules
{
    public KotaReaderEditorTarget(TargetInfo target) : base(target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.Add("KotaReader");
    }
}
