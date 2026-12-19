# Gmail communicatie instellen

Deze functie gebruikt de bestaande Gmail OAuth client-ID en client secret, maar een aparte refresh token. Laat de bestaande GMAIL_REFRESH_TOKEN staan voor de websiteaanvragen.

Cloudflare Worker crm, alleen Production:
- GMAIL_COMMUNICATION_REFRESH_TOKEN: secret, eigen Google OAuth token met gmail.readonly en gmail.send.
- GMAIL_COMMUNICATION_PASSWORD: secret, willekeurig wachtwoord van minimaal 24 ASCII-tekens. Gebruik een wachtwoordmanager en bewaar het niet in GitHub of chat.

De nieuwe API weigert toegang als een van de vereiste secrets ontbreekt of het wachtwoord ongeldig is. Bij de eerste aanmelding verifieert de server het lange wachtwoord en registreert de browser als vertrouwd apparaat met een zelfgekozen PIN van vier cijfers. Er worden twee willekeurige, Secure/HttpOnly/SameSite=Strict cookies gebruikt; wachtwoord, PIN en ruwe cookies worden niet in D1 of browseropslag bewaard. De afzonderlijke tabel `gmail_communication_devices` wordt indien nodig automatisch toegevoegd. Alleen HMAC-digests, tijdslimieten en een pogingenteller worden opgeslagen. Een apparaat blijft maximaal 30 dagen vertrouwd, een geopende sessie maximaal 12 uur. Vergrendelen trekt de actieve sessie in; Apparaat vergeten verwijdert de registratie. Na vijf onjuiste pogingen wordt de registratie verwijderd. Wachtwoordrotatie maakt alle bestaande registraties ongeldig. Een PIN wordt alleen aanvaard samen met het willekeurige apparaat-token. Alle cookie-authenticated POST-aanvragen vereisen dezelfde origin en een speciale aanvraagheader. De oude Bearer-authenticatie met het lange wachtwoord blijft voor compatibiliteit beschikbaar.

Gmail wordt per boeking rechtstreeks opgehaald wanneer de beheerder Communicatie opent. Het serveradres uit D1 wordt gebruikt en resultaten worden aanvullend op het exacte klantadres gefilterd. Er zijn maximaal 12 berichten per pagina; er worden geen mailboxkopieën in D1 opgeslagen. Het originele websitebericht blijft behouden. Meerdere boekingen met hetzelfde e-mailadres tonen dezelfde correspondentie. Bijlagen worden in deze versie niet opgehaald of verzonden. WhatsApp is een directe chatlink, geen synchronisatie.

Controleer bij ingebruikname: onjuiste wachtwoorden, ontbreken van secrets, een boeking met bekende ontvangen en verzonden berichten, paginering, een testbericht naar een eigen testcontact en een antwoord in dezelfde Gmail-thread. Deel nooit tokens in screenshots. Controleer ook dat de oorspronkelijke intake nog werkt.

De bestaande CRM-routes zijn niet door deze wijziging algemeen beveiligd. Dit wachtwoord beschermt uitsluitend de nieuwe Gmail-API. Voor volledige CRM-beveiliging moet de admin- en klanttoegang apart worden ontworpen.

## Templates en bijlagen
Onder Templates kun je eigen templates maken, categoriseren, dupliceren en verwijderen; de zes standaardtemplates kunnen worden aangepast maar blijven aanwezig voor de snelknoppen. In Communicatie > Nieuwe e-mail kun je een template kiezen en de ingevulde tekst controleren. Ontbrekende gegevens worden gemeld. De bestaande Gmail-ontgrendeling blijft vereist.
Bijlagen kunnen worden gekozen uit de overeenkomst, voorschotfactuur en zichtbare bestanden van dezelfde boeking (maximaal tien, samen circa 7,5 MB). Gmail-verzending gebruikt de bestaande OAuth-koppeling. Vragenlijstfoto's in R2 en het downloaden van Gmail-bijlagen zijn niet inbegrepen. De templates zelf gebruiken de bestaande CRM-API-toegang; algemene CRM-authenticatie is niet gewijzigd.
