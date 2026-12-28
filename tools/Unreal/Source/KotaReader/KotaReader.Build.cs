using UnrealBuildTool;

public class KotaReader : ModuleRules
{
    public KotaReader(ReadOnlyTargetRules target) : base(target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
        PrivateDependencyModuleNames.AddRange(new[] { "UnrealEd", "Landscape", "LandscapeEditor", "Foliage" });
    }
}
