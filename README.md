# ResQ

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.2.0.

## Local development with the deployed API

To start a local development server, run:

```bash
npm start -- --configuration development --host localhost --port 4200
```

Open [http://localhost:4200/login](http://localhost:4200/login) and sign in with your ResQ account. Development and production builds use [the deployed Render API](https://resq-api-79xy.onrender.com) directly over HTTPS. Actions performed after signing in use the real API. The `qa` configuration is reserved for isolated tests.

## Register an ESP32 from a floor plan

1. Open the editor for a floor with an active zone. If the floor has none, create and save a zone through **Areas**.
2. Select **Add ESP32** in **Plan elements**. Confirm the zone, device name and code, and enter the ThingSpeak Channel ID you are authorized to use. The template includes Espressif ESP32 specifications and the six supported measurements.
3. Select **Register device**. If the reference already exists, the editor offers placement only for a compatible device in the selected zone. You can also find a known reference under **Use existing**.
4. Choose **Activate device** if needed, then **Place on floor plan**. Registration, activation, and visual placement are separate operations. Retry an unconfirmed activation from the result panel without repeating registration.
5. Move the marker as needed and select **Save Floor Plan**. If synchronization fails, the editor keeps a browser draft and offers **Retry plan sync**. A version conflict preserves the draft and offers an explicit choice to load the server plan.

The Channel ID is a catalog reference. The server must already be configured to ingest measurements for the selected device. The editor reports administrative state, current telemetry, and connectivity separately.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

The ESP32 browser scenario runs against the explicit QA configuration and intercepts every API call. Start the server:

```bash
node node_modules/@angular/cli/bin/ng.js serve --configuration qa --host 127.0.0.1 --port 4308
```

Run the following in another terminal with Playwright available:

```bash
node scripts/e2e-esp32.mjs
```

For an external Playwright installation, set `RESQ_PLAYWRIGHT_MODULE` to the absolute path of its `index.mjs`. If using a locally installed Chromium browser instead of Playwright's browser, set `RESQ_CHROMIUM_EXECUTABLE` to its executable. Set `RESQ_EVIDENCE_DIR` to a directory outside the repository to capture screenshots. The scenario uses only mock records and does not write to production.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
