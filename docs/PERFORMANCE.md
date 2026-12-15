# Performance

L’obiettivo è un’immagine stabile a 60 fps con una ventina di fili, le scintille e il bloom, su una GPU media. Il synth non è il collo di bottiglia: lo è il tracking.

MediaPipe gira nel browser, sul video della webcam, con delega GPU e ricaduta sulla CPU se la GPU non è disponibile. I landmark passano da un filtro One Euro. Sotto una confidenza di circa 0.6 la mano non guida i fili. La latenza che senti, di solito qualche decina di millisecondi, è quasi tutta qui.

Il suono sta in un AudioWorklet. Corda e arpa sono Karplus-Strong a delay frazionario; l’arco eccita la stessa guida d’onda solo mentre il filo si allunga; la campana è una somma di parziali inarmonici. Un risuonatore di cassa, condiviso e leggero, accoppia i fili. Riverbero e limiter stanno sul grafo audio principale, non nel worklet. Il pizzicato parte nello stesso giro in cui viene riconosciuto il gesto, senza aspettare React.

In scena i fili sono un solo nastro, aggiornato ogni frame, con spessore, colore e vibrazione nello shader. Il bloom legge un buffer a mezza precisione. Il pixel ratio è limitato a 1.5 e l’antialias è spento: il glow copre il bordo.

Se i fotogrammi calano, abbassa il tetto dei fili, chiudi lo scheletro e, se serve, la camera di sfondo. Lo scheletro e il pannello di studio non sono nel percorso del suono.
