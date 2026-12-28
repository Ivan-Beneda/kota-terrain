#include "KotaReadCommandlet.h"

#include "Engine/World.h"
#include "EngineUtils.h"
#include "FileHelpers.h"
#include "HAL/FileManager.h"
#include "Landscape.h"
#include "LandscapeDataAccess.h"
#include "LandscapeEdit.h"
#include "LandscapeEditLayer.h"
#include "LandscapeEditorModule.h"
#include "LandscapeFileFormatInterface.h"
#include "LandscapeInfo.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_PRIMARY_GAME_MODULE(FDefaultGameModuleImpl, KotaReader, "KotaReader");
DEFINE_LOG_CATEGORY_STATIC(LogKota, Log, All);

namespace Kota
{
    // Native scene origin is the NW pixel centre of the Kóta crop, 900 m Bpv.
    constexpr double StepX = 799.9869668009307;
    constexpr double StepY = 799.9804946538825;
    constexpr int32 Section = 63;
    constexpr int32 Subsections = 2;

    struct FTile
    {
        int32 Col = 0, Row = 0, Width = 0, Height = 0;
        TArray<uint16> Samples;
    };

    static bool Read(const FString& Path, FTile& Tile)
    {
        TArray<FString> Parts;
        FPaths::GetBaseFilename(Path).ParseIntoArray(Parts, TEXT("-"), false);
        if (!FPaths::GetExtension(Path).Equals(TEXT("png"), ESearchCase::IgnoreCase)
            || Parts.Num() != 4 || Parts[0] != TEXT("kota"))
        {
            return false;
        }
        for (int32 I = 1; I < 4; ++I)
        {
            if (Parts[I].IsEmpty() || Parts[I].Len() > 4 || !Parts[I].IsNumeric())
            {
                return false;
            }
        }
        Tile.Col = FCString::Atoi(*Parts[1]);
        Tile.Row = FCString::Atoi(*Parts[2]);
        Tile.Width = Tile.Height = FCString::Atoi(*Parts[3]);
        if (FPaths::GetBaseFilename(Path) != FString::Printf(TEXT("kota-%d-%d-%d"), Tile.Col, Tile.Row, Tile.Width)
            || (Tile.Width != 127 && Tile.Width != 253 && Tile.Width != 505)
            || Tile.Col < 0 || Tile.Row < 0 || Tile.Col + Tile.Width > 1473 || Tile.Row + Tile.Height > 897)
        {
            return false;
        }
        // Reject unrelated images, including an 8-bit conversion of the right size.
        const int64 Size = IFileManager::Get().FileSize(*Path);
        TArray<uint8> Bytes;
        if (Size < 33 || Size > 2 * 1024 * 1024 || !FFileHelper::LoadFileToArray(Bytes, *Path)
            || Bytes.Num() != Size || Bytes[24] != 16 || Bytes[25] != 0)
        {
            return false;
        }
        const uint8 Signature[] = {137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82};
        if (FMemory::Memcmp(Bytes.GetData(), Signature, sizeof(Signature)) != 0)
        {
            return false;
        }
        for (int32 Start : {16, 20})
        {
            if (Bytes[Start] || Bytes[Start+1] || Bytes[Start+2]*256 + Bytes[Start+3] != Tile.Width)
            {
                return false;
            }
        }

        auto& Module = FModuleManager::LoadModuleChecked<ILandscapeEditorModule>("LandscapeEditor");
        const auto* Reader = Module.GetHeightmapFormatByExtension(TEXT(".png"));
        if (!Reader) return false;
        const FLandscapeFileResolution Resolution(Tile.Width, Tile.Height);
        const auto File = Reader->Validate(*Path);
        if (File.ResultCode != ELandscapeImportResult::Success || !File.PossibleResolutions.Contains(Resolution))
        {
            return false;
        }
        auto Imported = Reader->Import(*Path, Resolution);
        if (Imported.ResultCode != ELandscapeImportResult::Success || Imported.Data.Num() != Tile.Width * Tile.Height)
        {
            return false;
        }
        Tile.Samples = MoveTemp(Imported.Data);
        return true;
    }

    // One shared line of samples, no double-width border and no averaging.
    static bool Join(FTile& A, const FTile& B)
    {
        const bool East = A.Col + A.Width - 1 == B.Col && A.Row == B.Row;
        const bool South = A.Row + A.Height - 1 == B.Row && A.Col == B.Col;
        if ((!East && !South) || A.Width != B.Width || A.Height != B.Height) return false;
        const int32 Side = A.Width;
        for (int32 I = 0; I < Side; ++I)
        {
            const int32 Tail = East ? (I+1) * Side - 1 : (Side-1) * Side + I;
            const int32 Head = East ? I * Side : I;
            if (A.Samples[Tail] != B.Samples[Head]) return false;
        }
        if (East)
        {
            TArray<uint16> Rows;
            Rows.Reserve((2 * Side - 1) * Side);
            for (int32 Y = 0; Y < Side; ++Y)
            {
                Rows.Append(A.Samples.GetData() + Y * Side, Side);
                Rows.Append(B.Samples.GetData() + Y * Side + 1, Side - 1);
            }
            A.Width = Side * 2 - 1;
            A.Samples = MoveTemp(Rows);
        }
        else
        {
            A.Samples.Append(B.Samples.GetData() + Side, Side * (Side - 1));
            A.Height = Side * 2 - 1;
        }
        UE_LOG(LogKota, Display, TEXT("KOTA_SEAM %s %d matching vertices"), East ? TEXT("east") : TEXT("south"), Side);
        return true;
    }

    static ALandscape* Build(UWorld& World, const FTile& Tile)
    {
        ALandscape* Land = World.SpawnActor<ALandscape>(FVector(StepX * Tile.Col, StepY * Tile.Row, 73840.0), FRotator::ZeroRotator);
        if (!Land) return nullptr;
        Land->SetActorLabel(TEXT("Kota Terrain"));
        Land->SetActorRelativeScale3D(FVector(StepX, StepY, 640.0));
        TMap<FGuid, TArray<uint16>> Heights;
        TMap<FGuid, TArray<FLandscapeImportLayerInfo>> Materials;
        Heights.Add(FGuid(), Tile.Samples);
        Materials.Add(FGuid());
        // The imported world must not require a PNG, import machine or source folder to be present later.
        Land->Import(FGuid::NewGuid(), 0, 0, Tile.Width-1, Tile.Height-1, Subsections, Section,
            Heights, TEXT(""), Materials, ELandscapeImportAlphamapType::Additive, TArrayView<const FLandscapeLayer>());
        Land->PostEditChange();
        Land->RegisterAllComponents();
        return Land;
    }

    static bool Check(ALandscape& Land, const FTile& Tile)
    {
        ULandscapeInfo* Info = Land.GetLandscapeInfo();
        int32 Left = -1, Top = -1, Right = -1, Bottom = -1;
        if (!Info || !Info->GetLandscapeExtent(Left, Top, Right, Bottom)
            || Left || Top || Right != Tile.Width - 1 || Bottom != Tile.Height - 1)
        {
            UE_LOG(LogKota, Error, TEXT("Unexpected bounds %d %d %d %d"), Left, Top, Right, Bottom);
            return false;
        }
        // Read Landscape textures back through the editor, independently of the import buffer.
        TArray<uint16> Readback;
        Readback.Init(65535, Tile.Samples.Num());
        FLandscapeEditDataInterface Data(Info, FGuid(), false);
        Data.GetHeightDataFast(Left, Top, Right, Bottom, Readback.GetData(), Tile.Width);
        const FTransform Grid = Land.LandscapeActorToWorld();
        int32 Errors = 0;
        double WorstXY = 0., WorstZ = 0.;
        for (int32 I = 0; I < Readback.Num(); ++I)
        {
            const int32 X = I % Tile.Width;
            const int32 Y = I / Tile.Width;
            if (Readback[I] != Tile.Samples[I]) ++Errors;
            const double Height = LandscapeDataAccess::GetLocalHeight(Readback[I]);
            const FVector World = Grid.TransformPosition(FVector(X, Y, Height));
            const FVector Expected(StepX * (Tile.Col + X), StepY * (Tile.Row + Y), Tile.Samples[I] * 5. - 90000.);
            WorstXY = FMath::Max(WorstXY, FVector::Dist2D(World, Expected));
            WorstZ = FMath::Max(WorstZ, FMath::Abs(World.Z - Expected.Z));
        }
        UE_LOG(LogKota, Display, TEXT("KOTA_CHECK %dx%d samples=%d mismatch=%d xy_cm=%.9f z_cm=%.9f"),
            Tile.Width, Tile.Height, Readback.Num(), Errors, WorstXY, WorstZ);
        return Errors == 0 && WorstXY < 0.1 && WorstZ < 0.1;
    }
}

UKotaReadCommandlet::UKotaReadCommandlet()
{
    IsClient = false;
    IsServer = false;
    IsEditor = true;
    LogToConsole = true;
}

int32 UKotaReadCommandlet::Main(const FString& Params)
{
    using namespace Kota;
    FString Path, Other, Name;
    const bool Reopen = FParse::Param(*Params, TEXT("Reopen"));
    if (!FParse::Value(*Params, TEXT("KotaInput="), Path)
        || !FParse::Value(*Params, TEXT("KotaMap="), Name)
        || Name.IsEmpty() || Name.Len() > 40 || !FChar::IsAlpha(Name[0]))
    {
        UE_LOG(LogKota, Error, TEXT("Use -KotaInput=<PNG> -KotaMap=<name> [-KotaNext=<PNG>] [-Reopen]"));
        return 2;
    }
    for (TCHAR C : Name)
    {
        if (!FChar::IsAlnum(C) && C != TEXT('_')) return 2;
    }
    const FString Package = TEXT("/Game/") + Name;
    const FString File = FPackageName::LongPackageNameToFilename(Package, FPackageName::GetMapPackageExtension());
    if (IFileManager::Get().FileExists(*File) != Reopen || (!Reopen && FPackageName::DoesPackageExist(Package)))
    {
        UE_LOG(LogKota, Error, TEXT("Use a new map name to import or an existing map to check."));
        return 3;
    }
    FTile Tile;
    if (!Read(Path, Tile))
    {
        UE_LOG(LogKota, Error, TEXT("Expected an original 16-bit Kóta PNG with its export name."));
        return 4;
    }
    if (FParse::Value(*Params, TEXT("KotaNext="), Other))
    {
        FTile Next;
        if (!Read(Other, Next) || !Join(Tile, Next))
        {
            UE_LOG(LogKota, Error, TEXT("Need the next tile east or south. The full shared edge must match."));
            return 5;
        }
    }

    UWorld* World = Reopen ? UEditorLoadingAndSavingUtils::LoadMap(File) : UEditorLoadingAndSavingUtils::NewBlankMap(false);
    if (!World) return 6;
    ALandscape* Terrain = nullptr;
    if (Reopen)
    {
        for (TActorIterator<ALandscape> It(World); It; ++It)
        {
            if (Terrain) return 7;
            Terrain = *It;
        }
    }
    else
    {
        Terrain = Build(*World, Tile);
    }
    if (!Terrain || !Check(*Terrain, Tile)) return 8;
    if (!Reopen && !UEditorLoadingAndSavingUtils::SaveMap(World, Package)) return 9;
    if (IFileManager::Get().FileSize(*File) < 1) return 10;
    UE_LOG(LogKota, Display, TEXT("KOTA_OK %s %s"), Reopen ? TEXT("reopened") : TEXT("saved"), *Name);
    return 0;
}
