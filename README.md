# Lennox Publishing · Verlag Neue Galaxie

Autorenauftritt von **Lennox Berg**, der nach Angabe des Auftraggebers zum **Verlag Neue Galaxie** gehört. Lennox Publishing ist die Autorenmarke dieser Website. Verlagswebsite: https://maggieforeverywhere.com/neue-galaxie-verlag.html

Website mit zwei Buchprojekten und einem geschützten **Blog Creator**. Die öffentliche Website bleibt unter https://lennox-publishing.netlify.app erreichbar.

## Aufbau

- `frontend/`: direkt auf Netlify ausgelieferte HTML-, CSS-, JavaScript- und Bilddateien; enthält Startseite, Buchvorstellungen, Datenschutzentwurf, Cookie-Einstellungen und das Login/Dashboard unter `/blog-creator/`.
- `server/blog-service.mjs`: authentifizierte Blog-API und serverseitig gerenderte öffentliche Blogseiten.
- `db/schema.ts`, `drizzle/`: SQLite-Schema und erzeugte, versionierte Migrationen.
- `worker/index.ts`, `vite.config.ts`: Backend auf der bestehenden Sites-Veröffentlichung mit Cloudflare Workers und D1.
- `netlify.toml`: Netlify veröffentlicht ausschließlich `frontend/`. `/api/*`, `/blog` und `/blog/*` werden über einen Same-Origin-Proxy an das Backend weitergeleitet.

**D1 ist die dauerhaft gespeicherte SQLite-Datenbank.** Konten, gesalzene Passwort-Hashes, gehashte Sitzungskennungen, Login-Zähler, Beiträge, Entwürfe und hochgeladene Blogbilder (BLOBs) werden dort gespeichert. Es gibt keine flüchtige SQLite-Datei in einer Netlify Function und keine Speicherung der Beiträge im Browser. Die festen Buchcover bleiben Website-Assets.

Backend: https://lennox-publishing-neugestaltung.cleanrowan2.chatgpt.site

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

Für Discord im Sites-Backend ein OAuth2-Application-Setup anlegen und als Runtime-Werte setzen:

- `DISCORD_CLIENT_ID`
- `DISCORD_CLIENT_SECRET` (geheim; niemals ins Repository)

Im Discord Developer Portal als OAuth2 Redirect URI exakt `https://lennox-publishing.netlify.app/api/auth/discord/callback` eintragen. Die Guild- und Rollen-IDs stehen in `server/blog-service.mjs`. Das Redaktionskonto wird beim ersten erfolgreichen Rollen-Login automatisch angelegt; dafür sind keine Passwort-Bootstrap-Werte erforderlich. `BLOG_AUTH_SECRET` und die Owner-Bootstrap-Werte werden weiterhin nur vom getrennten bisherigen Backend für Websiteverwaltung und Passkey-Anmeldung verwendet.

Die produktiven OAuth-Werte werden als GitHub Actions Secrets hinterlegt und beim manuellen Deployment als Cloudflare Worker Secrets gesetzt. Für die getrennte Websiteverwaltung bleiben die vorhandenen Werte im bisherigen Sites-Backend. `.openai/hosting.json` enthält nur Site-Identität und logische Bindungen.

Blog-Creator-Sitzungen verwenden das Cookie `__Host-lennox_blog_oauth_session` (HttpOnly, Secure, SameSite=Lax); in SQLite liegt nur dessen Hash. Die Websiteverwaltung unter `/verwaltung/` behält ihren getrennten bisherigen Zugang. Die API prüft die passende Sitzung bei jedem geschützten Aufruf und erlaubt schreibende Browser-Anfragen nur von den beiden eingerichteten Website-Ursprüngen. Bei einer eigenen Domain muss die Origin-Liste und die Discord Redirect URI angepasst werden.

Anmeldeversuche werden über gehashte Benutzer- und Netzwerkkennungen in SQLite begrenzt. Öffentliche Endpunkte liefern ausschließlich veröffentlichte Beiträge und deren Titelbilder. Rohes HTML wird als Text dargestellt; Links erlauben nur HTTP, HTTPS und mailto. Der Editor meldet parallele Änderungen, statt diese still zu überschreiben. Antworten des Blogdienstes werden nicht zwischengespeichert.

## Cloudflare-Backend einrichten

Die Cloudflare-Datenbank startet absichtlich leer. Alte Blogbeiträge, Entwürfe und Bilder werden nicht übertragen. Das bestehende Backend und die Websiteverwaltung bleiben aktiv, bis der neue Worker getestet und der Netlify-Proxy gezielt umgestellt wurde.

1. In Cloudflare unter **Workers & Pages → D1 SQL database** eine Datenbank mit dem Namen `lennox-publishing` erstellen und ihre Datenbank-ID kopieren.
2. Im GitHub-Repository unter **Settings → Secrets and variables → Actions** diese Repository-Variablen anlegen: `CLOUDFLARE_ACCOUNT_ID` und `CLOUDFLARE_D1_DATABASE_ID`. Als Repository Secrets anlegen: `CLOUDFLARE_API_TOKEN`, `DISCORD_CLIENT_ID` und `DISCORD_CLIENT_SECRET`. Der Cloudflare API-Token muss Workers bearbeiten und D1-Migrationen ausführen dürfen. Secrets niemals in Issues, Chats oder den Quellcode kopieren.
3. Im Discord Developer Portal als OAuth2 Redirect URI `https://lennox-publishing.netlify.app/api/auth/discord/callback` eintragen. Server- und Rollen-ID sind bereits im Code festgelegt.
4. In GitHub **Actions → Deploy blog backend to Cloudflare → Run workflow** auswählen. Der Ablauf baut den Worker, spielt die SQL-Migrationen in die neue D1 ein, veröffentlicht den Worker und setzt Discord als Worker Secrets.
5. Erst nach erfolgreichem Test die Worker-URL aus Cloudflare verwenden, um in `netlify.toml` nur `/api/auth/discord/*`, `/api/admin/*`, `/api/blog/*`, `/blog` und `/blog/*` zum Worker umzuleiten. Die übrigen `/api/*`-Routen bleiben beim bisherigen Backend. Dadurch bleibt die getrennte Websiteverwaltung dort verfügbar.

Die GitHub-Action veröffentlicht nicht automatisch den Netlify-Proxy. Bis Schritt 5 bleibt der bisherige Blog-Backend-Endpunkt aktiv. Der neue Worker heißt `lennox-publishing-blog`.

## Entwicklung und Veröffentlichung

Node.js 22.13 oder neuer (Tests mit `node:sqlite` unter Node.js 24).

```sh
npm run install:ci
node --test tests/*.test.mjs
npm run db:generate  # nur nach Schemaänderungen
npm run build
```

Migrationen enthalten ausschließlich Schemaänderungen. Bereits veröffentlichte SQL-Dateien und Drizzle-Metadaten unverändert lassen; weitere Migrationen anhängen. Die Sites-Veröffentlichung spielt neue Migrationen vor dem Backend-Upload ein. Die lokalen Daten unter `.wrangler/` sind von der produktiven Datenbank getrennt und werden nicht eingecheckt.

Ein Push ins verbundene GitHub-Repository aktualisiert das statische Netlify-Frontend. Die Cloudflare-Backend-Veröffentlichung wird nach dem Einrichten der Repository-Variablen und Secrets manuell über GitHub Actions gestartet. `npm run deploy:cloudflare` baut den Worker, wendet D1-Migrationen remote an und veröffentlicht ihn. Die Datenbank-ID wird über `CLOUDFLARE_D1_DATABASE_ID` übergeben; ein Platzhalter kann nicht produktiv deployed werden.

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
