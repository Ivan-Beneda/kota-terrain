#pragma once

#include "CoreMinimal.h"
#include "Commandlets/Commandlet.h"
#include "KotaReadCommandlet.generated.h"

/** Standalone landscape builder. Only runs inside this disposable editor project. */
UCLASS()
class UKotaReadCommandlet : public UCommandlet
{
    GENERATED_BODY()

public:
    UKotaReadCommandlet();
    virtual int32 Main(const FString& Params) override;
};
