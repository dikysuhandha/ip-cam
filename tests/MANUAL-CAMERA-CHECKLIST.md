# Manual test checklist (run on the user's computer)

Environment: Chrome or Edge updated, webcam connected, internet active, project opened through VS Code Live Server.

1. Open `index.html` through Live Server. Confirm the page opens on `localhost`.
2. Click **START CAMERA** and choose **Allow** on the browser camera permission prompt.
3. Hold one hand in frame. Confirm green landmarks appear and the HUD hand count changes.
4. Try an open palm, pinch, thumbs-up, and rock sign. Confirm the mapped mode changes in Auto Gestures.
5. Select each effect manually: Story Rain, Love Hearts, Fireworks, and Laser Show.
6. Confirm hand skeleton, gesture labels, and mirror switches change the preview.
7. Click **SAVE PHOTO** and confirm a PNG file downloads.
8. Click **STOP** or press `ESC`. Confirm the camera indicator turns off and the webcam light switches off.
9. Repeat with two people visible; the hand tracker is configured for up to four hands.

The accuracy and FPS depend on webcam quality, browser/GPU support, lighting, and how clearly the hands are visible.
