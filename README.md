# Work Planner Hub

Voorstel Werkplanningssysteem: Web & App

1. Functionaliteiten

Gebruikersrollen:

Admin: Volledige rechten, systeemupdates via ZIP-upload met backup.

Planner: Kan werkplanningen aanmaken, bewerken en toewijzen.

Personeel: Kan eigen planning zien, taken beheren en foto's uploaden.

Werkplanning:

Taken met titel, omschrijving, start- en eindtijd.

Foto’s uploaden per taak.

Locatie toevoegen via Google Maps met pin.

Systeembeheer:

Admin kan updates uploaden via ZIP-bestand.

Voor update eerst volledige backup van systeem/data.

Update automatisch uitpakken en toepassen.

Design:

Interface in Google-stijl (zoals Gmail, Google Calendar).

Responsief, schoon en overzichtelijk.

Platformen:

Webapplicatie in PHP geschikt voor cPanel.

Mobiele app (bijvoorbeeld in React Native of Flutter).

2. Technologieën

Backend (PHP):

Framework: Laravel (voor eenvoud, veiligheid en structuur) of pure PHP indien gewenst.

Database: MySQL (cPanel standaard).

File uploads: Foto’s opslaan in aparte map, pad in DB.

Google Maps API voor locatie.

Frontend Web:

HTML5, CSS3 (Material Design CSS framework zoals Materialize of Google's MDC Web).

JavaScript (eventueel Vue.js of React voor dynamiek).

Mobiele App:

React Native of Flutter (cross-platform iOS/Android).

Google Maps integratie.

Foto-upload via mobiel.

3. Structuur en Workflow

Webinterface

Login scherm met rolherkenning.

Dashboard per rol.

Planner kan planning maken en foto’s + locatie toevoegen.

Personeel kan eigen planning bekijken + foto’s uploaden.

Admin kan backup maken en ZIP update uploaden.

Backup & Update systeem (Admin)

Backup: Maak ZIP van broncode + database dump.

Update: Upload ZIP → unpack en vervang oude bestanden → importeer database indien nodig.

Automatische rollback mogelijk bij fout.

4. Google Maps integratie

Inplannen van locatie met pin.

Opslaan van latitude en longitude in database.

Weergave kaart in planning details.

5. Veiligheid

Authenticatie en autorisatie per rol.

Upload validatie (bestandstype, grootte).

Backup en update alleen voor admin.

Wil je dat ik een startvoorbeeld schrijf voor de PHP backend, of een schets voor de mobiele app? Of wil je een gedetailleerde planning met milestones?

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://workflo-maps.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/fdb1f2bb-9e75-4615-a418-57698bfca5f8).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
