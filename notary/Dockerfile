# syntax=docker/dockerfile:1

# SwitchProof optional notary: ASP.NET Core 10 minimal API, metadata-only signing.
# Build context: this notary/ folder. Render (and other hosts) set PORT at runtime.

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY SwitchProof.Notary.Core/SwitchProof.Notary.Core.csproj SwitchProof.Notary.Core/
COPY SwitchProof.Notary.Api/SwitchProof.Notary.Api.csproj SwitchProof.Notary.Api/
RUN dotnet restore SwitchProof.Notary.Api/SwitchProof.Notary.Api.csproj

COPY SwitchProof.Notary.Core/ SwitchProof.Notary.Core/
COPY SwitchProof.Notary.Api/ SwitchProof.Notary.Api/
RUN dotnet publish SwitchProof.Notary.Api/SwitchProof.Notary.Api.csproj \
    --configuration Release \
    --output /app \
    --no-restore \
    /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app

# Production mode refuses to start without SWITCHPROOF_NOTARY_PRIVATE_KEY, so an
# ephemeral development key can never serve public traffic.
ENV ASPNETCORE_ENVIRONMENT=Production
ENV ASPNETCORE_HTTP_PORTS=8080

COPY --from=build /app ./

EXPOSE 8080
ENTRYPOINT ["dotnet", "SwitchProof.Notary.Api.dll"]
