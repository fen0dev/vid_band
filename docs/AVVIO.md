# Avvio

Serve Node recente e un browser con WebGL2, Web Audio e, per suonare con le mani, una webcam. Chrome o Edge sono la scelta più stabile per il tracking.

```bash
npm install
npm run dev
```

`npm install` copia il runtime di MediaPipe in `public/mediapipe/`. Il modello è già in `public/models/hand_landmarker.task`. Se quel file manca:

```bash
mkdir -p public/models
curl -L -o public/models/hand_landmarker.task \
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
```

Apri l’URL locale, premi **Entra nel palco** e accetta la camera. Il gesto serve anche a sbloccare l’audio: il browser non fa partire il suono da solo.

La camera si usa in specchio. In studio puoi spegnerlo. Se la neghi, il palco resta usabile dalla tastiera.

Build statica:

```bash
npm run build
npm run preview
```

Non c’è un server di applicazione. Tutto gira nel browser, in locale.
