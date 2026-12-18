# Gmail communicatie instellen

Deze functie gebruikt de bestaande Gmail OAuth client-ID en client secret, maar een aparte refresh token. Laat de bestaande GMAIL_REFRESH_TOKEN staan voor de websiteaanvragen.

Cloudflare Worker crm, alleen Production:
- GMAIL_COMMUNICATION_REFRESH_TOKEN: secret, eigen Google OAuth token met gmail.readonly en gmail.send.
- GMAIL_COMMUNICATION_PASSWORD: secret, willekeurig wachtwoord van minimaal 24 ASCII-tekens. Gebruik een wachtwoordmanager en bewaar het niet in GitHub of chat.

De nieuwe API weigert toegang als een van de vereiste secrets ontbreekt of het wachtwoord ongeldig is. Het wachtwoord wordt alleen in frontend-geheugen gehouden en wordt bij elke aanvraag op de server gecontroleerd. De gebruiker kan vergrendelen of het tabblad sluiten.

Gmail wordt per boeking rechtstreeks opgehaald wanneer de beheerder Communicatie opent. Het serveradres uit D1 wordt gebruikt en resultaten worden aanvullend op het exacte klantadres gefilterd. Er zijn maximaal 12 berichten per pagina; er worden geen mailboxkopieën in D1 opgeslagen. Het originele websitebericht blijft behouden. Meerdere boekingen met hetzelfde e-mailadres tonen dezelfde correspondentie. Bijlagen worden in deze versie niet opgehaald of verzonden. WhatsApp is een directe chatlink, geen synchronisatie.

Controleer bij ingebruikname: onjuiste wachtwoorden, ontbreken van secrets, een boeking met bekende ontvangen en verzonden berichten, paginering, een testbericht naar een eigen testcontact en een antwoord in dezelfde Gmail-thread. Deel nooit tokens in screenshots. Controleer ook dat de oorspronkelijke intake nog werkt.

De bestaande CRM-routes zijn niet door deze wijziging algemeen beveiligd. Dit wachtwoord beschermt uitsluitend de nieuwe Gmail-API. Voor volledige CRM-beveiliging moet de admin- en klanttoegang apart worden ontworpen.
