# Performance Room · struktur och verifiering

## Beslut för den här versionen

Produktmålet är 95 % för vart och ett av 20 områden. De tidigare procentsiffrorna var uppskattningar. Här används separata arbetsprov för att synliggöra vad som går att visa och vad som återstår. En lyckad teknisk testkörning kan aldrig ensam ge en UX-poäng eller vetenskaplig validering.

Team week är ingången. Schedule äger pass och match, Periodization anger veckans avsikt och Session Planner äger block och övningar. Squad äger spelarens ID och trupp. Performance äger de individuella målen, mätningarna och uppföljningen. Medical äger medicinska beslut. Inga riskpoäng eller automatiska dosändringar ingår.

| Område | Finns i grenen | Arbetsprov som återstår inför godkännande |
| --- | --- | --- |
| 1. Modulstruktur och navigation | Fem flikar med Team week som start. Coach view ligger separat. Datum följer med till underliggande pass. | Öppna en spelare via Squad, växla mellan veckor och återgå till rätt pass utan att tappa urval eller sparade mål. |
| 2. UX och visuell design | FS-komponenter, tangentbordsåtkomliga tabeller, mobilvyer och jämförelse som fäller ihop tomma mått. | Låt stab och tränare genomföra samma fem uppgifter på dator och mobil. Mät felklick, tid, läsbarhet och behov av hjälp. |
| 3. Today | Dagens plan, antal kompletta spelarmål, GPS-täckning, Wellness och RPE-svar per pass. Dubbelpass med dagsplan markeras. | Kontrollera en vilodag, ett dubbelpass och en matchdag. Stäm av inbjudna och svarande mot spelarappen. |
| 4. Team week | Week balance visar snitt per spelare, parat utfall hittills och hela veckans plan. Träning och match kan visas separat. | Räkna om en tvåmatchsvecka för hand. Stäm av vilka spelare som ingår i varje snitt och vad som visas vid ofullständig mätning. |
| 5. Individuella mikrocykler | Staben redigerar km, högfart och sprint per spelare och pass. Veckan summeras per individ och kan filtreras på positionsgrupp. | Två i staben planerar samma vecka. Kontrollera sparande, samtidiga ändringar, anpassade pass och ett uttryckligt nollmål. |
| 6. Coach view | Tränaren ser dagens pass, tillgänglighet och plan mot utfall med täckning. Individuella formulärsvar hålls utanför tränarvyn. | Kontrollera med riktigt tränarkonto att endast avsedda uppgifter kan läsas, även via direktlänkar och API. |
| 7. Spelarprofiler | Spelarens Squad-ID binder ihop plan, baslinjer, testresultat och uppföljning. Aktuell trupp styr urvalet. | Följ en övergång, en ny spelare och en arkiverad profil. Bekräfta att rätt historik återfinns utan att gamla spelare räknas i laget. |
| 8. Individuella baslinjer | 28 dagars referenser för träning, återhämtning och match visar antal observationer. Minst tre krävs per mått. Sparade referenser finns kvar. | Bestäm fönster och minsta urval med staben. Verifiera jämförbar speltid och skilj full match från inhopp innan matchreferenser används för mål. |
| 9. GPS och extern belastning | GPS-tid, distans, HML, HSR, sprint, accelerationer, inbromsningar och toppfart. Enheter normaliseras. Ny GPS hålls separat. | Verifiera leverantörens definitioner, zoner och mättid mot originalrapporten när importen återupptas. |
| 10. Wellness | Compare håller importerade poäng och spelarens svar på sömn, trötthet, ömhet och stress på respektive skala. Täckning visas per mått. | Stäm av källornas dagsgränser och skalriktning. Kontrollera dubbla rapporter, saknat svar och åtkomst med rätt konton. |
| 11. RPE och intern belastning | Participation kombinerar faktiskt deltagande med spelarens RPE. Visa enskilda pass och delsumma med underlag för veckan. | Följ ett utskick, ett sent svar och korrigerade minuter hela vägen från spelarappen. Säkerställ att planerad tid aldrig blir faktisk tid. |
| 12. Positionsjämförelser | Compare visar spelare, lag och aktuella Squad-grupper i samma pass. Week balance kan avgränsas till en grupp. | Bekräfta positionsgrupperna med staben. Kontrollera spelare som bytt roll under en match innan historiska rollkrav dras. |
| 13. Season Monitoring | 7, 14, 28 dagar och kalenderår. Växla mått i veckografen och öppna en vecka utan att ladda hela säsongen vid start. | Verifiera svarstid med en hel säsong och definiera säsongsgränser för klubbar som spelar över årsskiftet. |
| 14. Datakvalitet | Kontroller av enheter, intervall, dubbletter, framtidsdatum, lag, pass och identiteter. Ändrade värden får ny revision med bevarad källa. | Öva rättning av felaktig identitet och återkallelse. Bekräfta gallring, behörig granskare och rutiner för att godkänna data. |
| 15. Automatiserad GPS-import | Direktinmatning, fil, inklistring och API delar validering. Kolumnmallar kan återbrukas. Flera filer kan kontrolleras lokalt i en körning. | Anslut en godkänd leverantör först när det är dags. Prova fel, återförsök och larm. Leverantörsjobb och publicering av GPS är avstängda. |
| 16. Physical Testing | CMJ, 10/30 m, styrka, kraft, aerob kapacitet och asymmetri. Upp till tre försök, sida, protokoll och enhet. Historik för 1, 4 eller 13 veckor. | Fastställ klubbens testprotokoll och mätutrustning. Dubbelräkna ett återtest och kontrollera att olika metoder hålls isär. |
| 17. GPS per övning | Drill Library granskar uppmätta intervall mot block och övning i Session Planner. Repetitioner summeras per spelare före gruppsnitt. | Synka klockorna och stäm av ett verkligt pass. Bekräfta start, stopp, vilor, omgångar och hur ett ändrat pass ska godkännas på nytt. |
| 18. Vetenskapliga planeringsreferenser | Team week → References kopplar forskningskällor till matchtäthet, position och upplevd ansträngning. Staben sätter målen. | Låt ansvarig granska relevans för den egna truppen, godkänna lokala regler och välja datum för omprövning. |
| 19. Spelarens egen upplevelse | My Performance visar My week med egna svar, Wellness-dagar och uppmätt distans när underlag finns. Mobilflöde för RPE. | Testa med ett separat länkat spelarkonto från befintlig FS Player-avisering till kvittens i Team week. Verifiera integritet vid kontobyte. |
| 20. Skalbarhet för andra klubbar | Registret isolerar organisationer och lag. Samma spelar-ID i två lag testas lokalt. Kolumnmallar saknar spelar- och passkopplingar. | Anslut ytterligare en klubbs egna Squad-, Schedule- och planeringskällor. Verifiera tidszon, dataseparation och prestanda. Den äldre källan är låst till Courage. |

## Tre kontrollfall för staben

1. Gå till **Team week → Week balance**. Ge tre spelare målen 7, 5 och 0 km för veckans enda träning. Veckosnittet blir 4 km. Om den första saknar GPS och övriga har 4,75 respektive 0 km, ska jämförelsen visa plan 2,5 km, utfall 2,375 km och differens −125 m för två spelare. Första spelaren saknar underlag. 0 km finns med i snittet.
2. Gå till **Today → Participation**. En spelare som deltagit 34 minuter och svarat 6 får 204 AU. Saknas svaret eller den faktiska tiden ska det stå ett streck. Ett uteblivet svar får aldrig sänka gruppens medel. Öppna **Team week → Workload → Compare** och kontrollera antalet bakom varje mått.
3. Granska två spelare i **Team week → Drill Library**. En mäter 100 m på 60 s och 140 m på 120 s. Den andra mäter 50 m på 60 s. Förväntat snitt är 145 m och 65 m/min. Byte av blockversion eller längd kräver granskning. Hela passets GPS får aldrig fördelas schablonmässigt på övningar.

## Registrering och integrationer

**Data → Add data** har direktinmatning, fil, klistra in och kontroll av flera filer. Vid inklistring från kalkylark behövs rubriker. Använd CSV, TSV eller en JSON-lista av objekt i UTF-8. En binär Excel-arbetsbok kan inte öppnas direkt. Varje källa omfattar en måndag till söndag, maximalt 500 rader, 30 kolumner och 160 000 byte. Kontroll av flera filer omfattar högst 20 filer och 2 000 rader lokalt. Den skickar aldrig filerna till servern.

Välj fältnamn och enheter. Spara en kolumnmall utan personkopplingar. Kontrollera att rubrikerna saknar personuppgifter innan mallen delas. Vid avvikande externa ID väljer staben rätt spelare och aktivitet för den aktuella filen. Ingen namnmatchning. Rader med fel blockerar sparande av hela inläsningen. All GPS och alla övningsintervall stannar i granskning, avskilt från godkänd GPS.

### Kontrakt v1

- `GET /api/performance-load-plan?view=source-register&kind=gps&week=2026-11-23` läser vald vecka. `weeks=1..13` väljer omfång bakåt. `history=1` avser en vecka. Svaret innehåller aktuell revision och normaliserade rader. Organisation, lag och användare hämtas från den autentiserade kontexten.
- `POST` till samma resurs tar en vecka i taget. `validate` kontrollerar indata och källornas identiteter utan att skriva. `commit` kontrollerar igen och jämför med lagrade revisioner under transaktionslås. Identiskt aktuellt innehåll ger ingen ny revision. Vid motstridig ändring krävs förnyad granskning. Korrigeringar kräver samma logiska nyckel. Ett byte av identitet behöver separat hantering.
- Exemplet använder påhittade ID. För en verklig kontroll måste de finnas i aktuell Squad och Schedule. Direktanrop kräver befintlig FS-inloggning och stabsbehörighet. Inga uppgifter från denna modell lämnas till en extern tjänst.

```json
{
  "version": 1,
  "mode": "validate",
  "week": "2026-11-23",
  "revision": 0,
  "label": "Example",
  "mapping": { "KM": "distanceKm" },
  "links": [
    { "key": "playerId", "external": "P01", "id": "qa-player-a" },
    { "key": "activityId", "external": "A01", "id": "qa-training" }
  ],
  "raw": "date,playerId,activityId,KM,hsrM,sprintM,maxMs\n2026-11-25,P01,A01,5.1,320,0,8.5"
}
```

| Typ | Nyckel och betydelse |
| --- | --- |
| `gps` | Spelare, datum och Schedule-pass. Distans i m eller km. GPS-tid i min, HML, HSR och sprint i m, toppfart i km/h eller m/s, accelerationer och inbromsningar i antal. En zonetikett bekräftar inte att trösklarna är jämförbara. |
| `drill` | Samma nyckel samt block och valfritt stabilt repetitions-ID. Övnings-ID, start och slut i sekunder krävs. Vid flera pass på dagen behövs en entydig koppling. Överlappande intervall avvisas. |
| `exposure` | Spelare, datum och pass. Verkliga deltagarminuter från staben. Officiella matchminuter och GPS-tid hålls isär. |
| `test` | Spelare, datum, test, metod med utrustning och sida. Råförsök sparas. Jämförelser kräver samma enhet, antal försök och urvalsmetod. |

## Drift och verifiering

Råtexten för varje ändrande inläsning, fältmappning, kopplingar, avsändare, tid och revision lagras privat. Råtext läses aldrig ut via klientens registerfråga. Revisioner kan granskas i Data. Om lagringen är otillgänglig går det att förhandsgranska utan att spara. Slå aldrig på en ny klubb mot den äldre globala källan.

Databasändringen `supabase/migrations/20261224193500_performance_source_register.sql` krävs för registerlagring. Den är provad mot en lokal PostgreSQL-instans med testidentiteter. Produktion, verkliga exporter, aviseringar till spelare och tredjepartsanslutningar ingår inte i den här verifieringen.

- `qa/performance-structure.test.mjs` testar bland annat enheter, ID, referenser, upprepade övningsintervall och interna mått.
- `qa/performance-register.native.test.mjs` och `qa/performance-scheduled-rpe.native.test.mjs` provar transaktioner, rättningar, isolering och spelarens svar i en tillfällig databas.
- `qa/performance-room.smoke.spec.mjs` och `qa/performance-load-plan.api.spec.mjs` kontrollerar bland annat vyer, rollgränser, sparande och felvägar. Komplettera med spelarappens tester av tid och påminnelser när kopplingen ändras.
- För driftsättning krävs även ordinarie databaskontroll, tillämpning på rätt miljö och verifiering med rätt roller. Inga verkliga GPS-rader behövs för att verifiera tomma lägen.
