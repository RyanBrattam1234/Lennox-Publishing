# Lennox Publishing · Verlag Neue Galaxie

Autorenauftritt von **Lennox Berg**, der nach Angabe des Auftraggebers zum **Verlag Neue Galaxie** gehört. Lennox Publishing ist die Autorenmarke dieser Website. Verlagswebsite: https://maggieforeverywhere.com/neue-galaxie-verlag.html

Website mit zwei Buchprojekten und einem geschützten **Blog Creator**. Die öffentliche Website bleibt unter https://lennox-publishing.netlify.app erreichbar.

## Aufbau

- `frontend/`: direkt auf Netlify ausgelieferte HTML-, CSS-, JavaScript- und Bilddateien; enthält Startseite, Buchvorstellungen, Datenschutzentwurf, Cookie-Einstellungen und das Login/Dashboard unter `/blog-creator/`.
- `server/blog-service.mjs`: authentifizierte Blog-API und serverseitig gerenderte öffentliche Blogseiten.
- `db/schema.ts`, `drizzle/`: SQLite-Schema und erzeugte, versionierte Migrationen.
- `worker/index.ts`, `vite.config.ts`: Blog-Backend auf Cloudflare Workers mit D1.
- `netlify.toml`: Netlify veröffentlicht ausschließlich `frontend/`. Blog-Anmeldung, Blog-API und Blogseiten werden an Cloudflare weitergeleitet; andere `/api/*`-Routen bleiben beim bisherigen Backend.

**D1 ist die dauerhaft gespeicherte SQLite-Datenbank.** Konten, gesalzene Passwort-Hashes, gehashte Sitzungskennungen, Login-Zähler, Beiträge, Entwürfe und hochgeladene Blogbilder (BLOBs) werden dort gespeichert. Es gibt keine flüchtige SQLite-Datei in einer Netlify Function und keine Speicherung der Beiträge im Browser. Die festen Buchcover bleiben Website-Assets.

Blog-Backend: https://lennox-publishing-blog.ryanbrau2.workers.dev<br>
Legacy-Backend für die getrennte Websiteverwaltung und Buch-APIs: https://lennox-publishing-neugestaltung.cleanrowan2.chatgpt.site

## Netlify-Forms an Discord senden

`frontend/netlify/functions/discord-form.mjs` nimmt Netlify-Form-Webhooks entgegen und sendet Formularname, Einsendungszeit, Eintrags-ID, Formularfelder und – falls Netlify sie im Webhook-Payload mitliefert – die IP-Adresse als kompaktes Discord-Embed. Nutzer-Erwähnungen sind deaktiviert; überlange Einträge werden gekürzt.

1. In Netlify unter **Site configuration → Environment variables** `DISCORD_WEBHOOK_URL` (Discord-Webhook-URL) und `NETLIFY_FORMS_WEBHOOK_TOKEN` (zufälliges, geheimes Token) setzen. Zum Erzeugen des Tokens eignet sich `openssl rand -hex 32`.
2. Die Site neu deployen, damit Netlify die Function bereitstellt.
3. Unter **Forms → Form notifications → Add notification → Outgoing webhook** die URL `https://<deine-domain>/.netlify/functions/discord-form?token=<dasselbe-token>` für das betreffende Formular eintragen.

Das Token schützt den Endpunkt vor fremden Aufrufen. Nicht in den Quellcode oder öffentliche Logs übernehmen. Die Function kann nur eine IP anzeigen, wenn Netlify diese im Webhook-Payload als `ip`, `client_ip` oder `ip_address` sendet; sie liest bewusst keine IP aus frei manipulierbaren Anfrage-Headern. Formularinhalte und eine mitgesendete IP werden an Discord übertragen. Vor dem produktiven Einsatz muss die Datenschutzerklärung diese Verarbeitung und den Drittanbieter berücksichtigen.

## Blog Creator verwenden

1. `/blog-creator/` öffnen und **Mit Discord fortfahren** wählen. Nur Mitglieder des eingerichteten Discord-Servers mit der festgelegten Rolle erhalten eine Sitzung.
2. „Neuer Beitrag“ wählen, Titel und Text schreiben; Kurzbeschreibung und Titelbild sind optional.
3. Über die Textleiste Überschriften, fettgedruckte Texte, Listen und Links einfügen. „Vorschau“ öffnet eine unveröffentlichte Ansicht.
4. „Entwurf speichern“ hält den Beitrag privat. „Veröffentlichen“ stellt ihn direkt auf der Website und im Blog bereit, ohne erneutes Website-Deployment.
5. Bestehende Beiträge lassen sich ändern, wieder offline nehmen oder nach einer Bestätigung endgültig löschen.
Es wird erst nach einem Klick auf einen Speicherbutton gespeichert. Bei ungespeicherten Änderungen erscheint beim Wechseln/Verlassen ein Hinweis. Blogbilder werden im Browser auf maximal 1.600 Pixel Kantenlänge verkleinert; der Server akzeptiert JPG/PNG/WebP bis 900 KB. Das Projekt begrenzt den Bildspeicher auf 200 MB. Der Editor listet die letzten 500 Beiträge; der öffentliche Blog ist mit 12 Beiträgen je Seite paginiert.

## Zugang und Sicherheit

Produktive Zugangsdaten gehören **nicht** ins öffentliche Repository. Die Blog-Creator-Anmeldung verwendet Discord OAuth2 mit den Scopes `identify` und `guilds.members.read`; Discord-Passwörter werden der Website nicht übermittelt. Discord prüft Servermitgliedschaft und die festgelegte Rolle bei jeder Anmeldung. Nutzer mit dieser Rolle bearbeiten gemeinsam dasselbe Redaktionskonto. Die Sitzung läuft nach acht Stunden ab; eine Rollenänderung beendet bereits laufende Sitzungen nicht sofort.

Für Discord im Cloudflare Worker eine OAuth2-Application anlegen und als Worker Secrets setzen:

- `DISCORD_CLIENT_ID`
- `DISCORD_CLIENT_SECRET` (geheim; niemals ins Repository)

Im Discord Developer Portal beide OAuth2 Redirect URIs eintragen:

- `https://lennox-publishing.netlify.app/api/auth/discord/callback` für den Blog Creator
- `https://lennox-publishing.netlify.app/api/auth/discord/owner-callback` für die Websiteverwaltung

Die Guild-, Rollen- und Owner-IDs stehen im Servercode. Das Blog-Redaktionskonto wird beim ersten erfolgreichen Rollen-Login angelegt. Die Websiteverwaltung akzeptiert ausschließlich die festgelegte Discord-ID und erfordert dieselbe Serverrolle. Beide Sitzungen sind getrennt und laufen nach acht Stunden ab.

Die produktiven OAuth-Werte werden als GitHub Actions Secrets hinterlegt und beim manuellen Deployment als Cloudflare Worker Secrets gesetzt. `.openai/hosting.json` enthält nur Site-Identität und logische Bindungen.

Blog-Creator-Sitzungen verwenden `__Host-lennox_blog_oauth_session`; die Websiteverwaltung verwendet das getrennte Cookie `__Host-lennox_owner_session`. Beide sind HttpOnly, Secure und SameSite=Lax; in SQLite liegt nur der jeweilige Sitzungs-Hash. Die Verwaltung ist ausschließlich für die festgelegte Discord-ID zugänglich. Die API prüft die passende Sitzung bei jedem geschützten Aufruf und erlaubt schreibende Browser-Anfragen nur von den eingerichteten Website-Ursprüngen. Bei einer eigenen Domain müssen Origin-Liste und Discord Redirect URIs angepasst werden.

Anmeldeversuche werden über gehashte Benutzer- und Netzwerkkennungen in SQLite begrenzt. Öffentliche Endpunkte liefern ausschließlich veröffentlichte Beiträge und deren Titelbilder. Rohes HTML wird als Text dargestellt; Links erlauben nur HTTP, HTTPS und mailto. Der Editor meldet parallele Änderungen, statt diese still zu überschreiben. Antworten des Blogdienstes werden nicht zwischengespeichert.

## Cloudflare-Backend einrichten

Die Cloudflare-Datenbank startet absichtlich leer. Alte Blogbeiträge, Entwürfe, Bilder und Buchänderungen werden nicht übertragen. Websiteverwaltung, Blog Creator und Buch-APIs verwenden nach dem Umzug dieselbe neue Datenbank.

1. In Cloudflare unter **Workers & Pages → D1 SQL database** eine Datenbank mit dem Namen `lennox-publishing` erstellen und ihre Datenbank-ID kopieren.
2. Im GitHub-Repository unter **Settings → Secrets and variables → Actions** die Repository-Variablen `CLOUDFLARE_ACCOUNT_ID` und `CLOUDFLARE_D1_DATABASE_ID` anlegen. Als Repository Secrets anlegen: `CLOUDFLARE_API_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_APPLICATION_PUBLIC_KEY` und `DISCORD_BOT_TOKEN`. Der Cloudflare API-Token muss Workers bearbeiten und D1-Migrationen ausführen dürfen. Secrets niemals in Issues, Chats oder den Quellcode kopieren.
3. Im Discord Developer Portal beide OAuth2 Redirect URIs eintragen: `https://lennox-publishing.netlify.app/api/auth/discord/callback` und `https://lennox-publishing.netlify.app/api/auth/discord/owner-callback`.
4. In GitHub **Actions → Deploy blog backend to Cloudflare → Run workflow** auswählen. Der Ablauf baut den Worker, spielt D1-Migrationen ein, veröffentlicht den Worker, setzt Discord-Worker-Secrets und registriert den Slash-Command.
5. Netlify leitet Blog- und Verwaltungsrouten an den Worker weiter. Dadurch verwenden die Buchverwaltung im Browser und die Discord-Befehle dieselbe D1-Datenbank; alte Inhalte werden nicht automatisch kopiert.

Der neue Worker heißt `lennox-publishing-blog`. Für die Discord-Interaktionen muss zusätzlich die angegebene Endpoint URL in den Einstellungen der Discord-Anwendung gespeichert werden.

## Bücher über Discord verwalten

Der Slash-Command läuft direkt im bestehenden Cloudflare Worker und benötigt keinen dauerhaft laufenden Bot-Server. Er verwendet Cloudflare Workers/D1 im bestehenden Hosting und arbeitet innerhalb der jeweiligen Cloudflare-Tarif- und Nutzungslimits. Nur die Discord-Benutzer-ID `1136331830421897326` im Server `1581006180967251990` darf die Befehle ausführen.

1. Im Discord Developer Portal in der vorhandenen Anwendung unter **Bot** einen Bot hinzufügen und den Bot-Token als GitHub Actions Secret `DISCORD_BOT_TOKEN` speichern. Unter **General Information** den **Public Key** als `DISCORD_APPLICATION_PUBLIC_KEY` speichern. Den vorhandenen `DISCORD_CLIENT_ID` wiederverwenden.
2. Den Bot über **OAuth2 → URL Generator** mit den Scopes `bot` und `applications.commands` in den Discord-Server einladen. Zusätzliche Berechtigungen sind nicht erforderlich.
3. Als **Interactions Endpoint URL** in der Anwendung `https://lennox-publishing-blog.ryanbrau2.workers.dev/api/discord/interactions` eintragen. Dazu muss `DISCORD_APPLICATION_PUBLIC_KEY` bereits als Secret eingetragen und der Deploy-Workflow erfolgreich gelaufen sein.
4. In GitHub **Actions → Deploy blog backend to Cloudflare → Run workflow** erneut ausführen. Die Action veröffentlicht `/buch` als Server-Slash-Command im festgelegten Discord-Server.

Verwendung: `/neues buch` erstellt ein Buchprojekt (Titel, Status und Beschreibung erforderlich; Untertitel und Cover optional). `/buch bearbeiten` bietet Buchauswahl und optionale Änderungen inklusive Cover ersetzen/entfernen; `/buch liste` zeigt Bücher und Kennungen. Cover müssen JPG, PNG oder WebP sein und dürfen höchstens 900 KB groß sein. Änderungen landen in derselben D1-Buchdatenbank, die auch die Websiteverwaltung verwendet.

## Entwicklung und Veröffentlichung

Node.js 22.13 oder neuer (Tests mit `node:sqlite` unter Node.js 24).

```sh
npm run install:ci
node --test tests/*.test.mjs
npm run db:generate  # nur nach Schemaänderungen
npm run build
```

Migrationen enthalten ausschließlich Schemaänderungen. Bereits veröffentlichte SQL-Dateien und Drizzle-Metadaten unverändert lassen; weitere Migrationen anhängen. Die GitHub-Action spielt neue Migrationen vor dem Worker-Deployment remote ein. Die lokalen Daten unter `.wrangler/` sind von der produktiven Datenbank getrennt und werden nicht eingecheckt.

Ein Push ins verbundene GitHub-Repository aktualisiert das statische Netlify-Frontend. Die Cloudflare-Backend-Veröffentlichung wird nach dem Einrichten der Repository-Variablen und Secrets manuell über GitHub Actions gestartet. `npm run deploy:cloudflare` baut den Worker, wendet D1-Migrationen remote an und veröffentlicht ihn. Die Workflow-Action setzt auch die Discord-Secrets und registriert die Buchbefehle. Die Datenbank-ID wird über `CLOUDFLARE_D1_DATABASE_ID` übergeben; ein Platzhalter kann nicht produktiv deployed werden.

## Buchprojekte und Datenschutz

- Das Licht von Bethlehem: bestehendes Buchprojekt mit Cover, Beschreibung und Entwicklungsstand.
- Abenteuer mit Maggie: zweites Buchprojekt mit dem bereitgestellten Cover. Es ist kein Veröffentlichungstermin und kein Verkauf angekündigt.
- Das Kontaktformular ist als Netlify Form `kontakt` mit Honeypot eingerichtet; nach dem Website-Deploy sollte es im Netlify-Formularbereich erscheinen.
- Das Impressum bleibt auf Wunsch pausiert.
- Die Datenschutzerklärung bleibt ein ausdrücklich gekennzeichneter **Entwurf** mit der E-Mail-Adresse. Die früher zurückgestellten vollständigen Betreiberangaben sind weiterhin offen. Die neuen Blog-, SQLite-, Hosting- und Sitzungsdaten sind beschrieben; die Vertragskette und tatsächlichen Hosting-/Sicherungsbedingungen müssen vor der endgültigen Fassung bestätigt werden. Wenn Netlify-Formulare per Discord-Webhook weitergeleitet werden, müssen Formularinhalte, mögliche IP-Übermittlung und Discord zusätzlich transparent aufgeführt werden.
- Es gibt keine eingebauten Analyse- oder Marketingdienste. Das optionale Hinweis-Cookie `lennox_privacy_notice` wird nur nach ausdrücklicher Auswahl für bis zu 180 Tage gesetzt. Das notwendige Login-Cookie wird separat erklärt und über Abmelden beendet.

Der Blog beginnt ohne erfundene Beiträge. Die erste echte Veröffentlichung erfolgt durch die Redaktion. Eine Erreichbarkeitsprüfung oder ein erfolgreiches Deployment bestätigt keine rechtliche Vollständigkeit des Impressums oder Datenschutzentwurfs.


## iPhone-Homescreen und mobile Nutzung

Die Website hat ein Web-App-Manifest mit `display: standalone`, ein eigenes LP-App-Icon in Navy/Gold, ein Apple-Touch-Icon (180 × 180), PNG-Icons (192/512), eine maskierbare Variante und lokale Installationshinweise. In Safari: Teilen (ggf. zuerst „Mehr“) → „Zu Home-Bildschirm hinzufügen“ → „Als Web-App öffnen“ aktiviert lassen → „Hinzufügen“. Die veröffentlichte Netlify-Adresse verwenden.

„Als App hinzufügen“ auf der Startseite und im Footer erklärt die Schritte. In unterstützenden Browsern kann auch deren Installationsdialog verwendet werden. In der gestarteten Web-App werden die Installationsknöpfe ausgeblendet und im Footer eine Aktualisierung angeboten. Der Vektor-Entwurf liegt in `frontend/assets/icons/app-icon.svg`; die vorhandene Libre-Caslon-Schrift liefert die LP-Konturen (OFL). `node scripts/generate-app-icons.mjs` erzeugt die eingecheckten PNG-Größen mit dem im Entwicklungstoolchain vorhandenen Sharp.

Der Service Worker `/sw.js` wird beim normalen ersten Website-Aufruf nicht registriert, sondern erst beim Öffnen der Installationshilfe oder im installierten App-Modus. Er speichert nur eine feste Liste öffentlicher Assets und eine allgemeine Offline-Hinweisseite. HTML-Seiten, Blogbeiträge und sämtliche API-/Auth-/Upload-Antworten bleiben netzbasiert. API-Aufrufe und Schreibzugriffe werden nicht abgefangen. Das Dashboard wird nicht offline gespeichert, und es gibt keine Warteschlange für unveröffentlichte Texte. Der Browser kann den öffentlichen Cache über seine Website-Daten entfernen.

Schriftgrößen und Touchflächen auf kleinen Bildschirmen, sichere Abstände zum Displayrand, mobile Dialoge und Tastaturfelder wurden angepasst. Die Beitragsliste im mobilen Blog Creator ist einklappbar. Ein Hinweis informiert bei fehlender Verbindung; Texte bleiben nur im geöffneten Editor-Tab erhalten, bis sie ausdrücklich online gespeichert werden. Ein Aktualisieren aus der Web-App und interne Seitenwechsel fragen bei ungespeicherten Änderungen nach.
