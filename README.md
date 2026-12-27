# Back-up van web-apps

Bewaart de gegevens van al je web-apps op `<naam>.github.io` in één bestand en zet ze ook weer terug. Handig voor een nieuwe laptop, een andere browser of als je browsergegevens gewist zijn.

Het bestand wordt in je browser gemaakt en nergens naartoe gestuurd.

*English: saves the data of all your web apps on `<name>.github.io` in one file and restores it. Everything happens in your browser. The page has an English button.*

## Waarom dit kan

Een browser bewaart gegevens [per origin](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API): het adres zonder het deel na de domeinnaam. Alle pagina's op `<naam>.github.io` delen dus één opslag. De pagina moet daarom zelf ook op dat adres staan; een gedownloade kopie kan niet bij de gegevens.

## Gebruiken

1. Open de pagina. Standaard maak je een back-up zonder wachtwoord; je sleutels en toegangscodes blijven er dan uit. Wil je die ook bewaren, kies dan *Met wachtwoord*.
2. Klik op *Back-up maken* en bewaar het bestand buiten je browser.
3. Terugzetten: klik op *Open een back-up*, sluit de andere tabbladen van je apps, vink aan wat je terug wilt en klik op *Terugzetten*. Zolang de pagina open blijft, kun je het ongedaan maken.

## Sleutels en toegangscodes

| | Met wachtwoord | Zonder wachtwoord |
| --- | --- | --- |
| Bestand | versleuteld (AES-256-GCM, sleutel via PBKDF2 met [600.000 rondes](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2)) | leesbare tekst |
| NS-sleutel, Claude-sleutel, GitHub-token, toegangscodes | gaan mee | blijven eruit |
| Pushmeldingen, slot met vingerafdruk, gekoppelde map | blijven eruit | blijven eruit |

- Een vergeten wachtwoord is niet te herstellen.
- Bij terugzetten houdt een browser de sleutels en sloten die niet in het bestand zitten.
- Bij apps die deze pagina niet kent, herkent hij sleutels aan de naam (`token`, `password`, `sleutel`) of aan de vorm (`ghp_…`, `sk-…`). Zo'n controle kan iets missen. Kies bij twijfel voor een wachtwoord.

## Waar je op moet letten

- Een back-up geldt voor één browser op één apparaat.
- Niet meegenomen: Labkit als Windows-programma, OV-tool als Android-app en tools die je als los bestand opent.
- De Investment tracker bewaart metingen op je eigen Worker. Hier gaat het alleen om de instellingen.
- Getest in Chromium met Labkit, Leeromgeving, StatiViewer, Stagetracker, OV-tool en de Investment tracker. Niet getest in Firefox, Safari of op een telefoon.

## Op je eigen website zetten

Kies bij *Settings → Pages* voor *Deploy from a branch*, `main`, `/ (root)`. Op een gratis account werkt dat [alleen in een openbare repository](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site).

## Voor ontwikkelaars

Geen dependencies en geen build. `backup.js` leest en schrijft de opslag, `crypt.js` versleutelt, `app.js` is de interface en `text.js` bevat de teksten. Bovenaan `backup.js` staat welke sleutels bij welke app horen (`APPS`) en wat er niet zomaar in een bestand mag (`RULES`). Een nieuwe app gaat vanzelf mee; bewaart die app een sleutel, zet dan een regel in `RULES`.

```
node --test             # tests met nagemaakte gegevens
node check-browser.js   # dezelfde pagina in een echte browser (vraagt Playwright)
```

Nieuwe versie: verhoog `VERSION` in `app.js` en het nummer in `version.json`. Een geopende pagina toont dan een knop om bij te werken.
