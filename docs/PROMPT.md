# Real-Time Hand-Tracked Light-Thread Instrument in TouchDesigner

**Project Title:** Fingertip Light Threads — Accumulating Spatial String Instrument

## Objective

Build a high-performance, real-time interactive system in TouchDesigner that turns the space in front of the performer into a playable instrument made of luminous threads. Using webcam-based hand tracking, the system draws and maintains glowing “strings” that connect and follow specific fingertips. Gestures tension, pluck, and excite these threads visually and sonically. Threads persist and accumulate, creating an evolving, spatial instrument the performer can play with both hands.

## Core Interaction Model

### Hand & Finger Tracking
- Use MediaPipe Hands (via Python or the official TouchDesigner MediaPipe integration / custom CHOP) for robust real-time tracking of up to two hands.
- Extract the five fingertip landmarks per hand (indices 4, 8, 12, 16, 20) plus wrist and palm landmarks for stability.
- Apply temporal smoothing (exponential or One-Euro filter) and confidence thresholding. Discard or fade landmarks below ~0.6 confidence.
- Map 2D image coordinates into a consistent 3D interaction volume (camera-relative or calibrated world space). Support both raw image-plane mapping and optional depth estimation / simple plane projection for more spatial feel.
- Output clean fingertip positions, velocities, and accelerations as CHOPs.

### Thread Creation & Management
- A thread is a persistent visual and sonic connection between two fingertips (same hand or cross-hand).
- Creation triggers (configurable):
  - Pinch-to-create (thumb + finger tip distance below threshold for N frames)
  - Double-tap / short hover + open gesture
  - Explicit “spawn” gesture or keyboard/OSC override for testing
- Each thread stores:
  - Endpoint landmarks (or soft attachment points that can slide)
  - Rest length (length at creation)
  - Current tension (normalized stretch)
  - Age, energy, and excitation state
  - Unique ID and optional material/timbre parameters
- Threads accumulate. Provide soft limits (e.g., max 24–32 active threads) with graceful aging, fading, or manual dismissal (open palm wipe, specific gesture, or UI).
- Support multi-finger polyphony and cross-hand strings.

### Gestures
- **Pull taut**: When the Euclidean distance between endpoints exceeds rest length by a controllable amount, increase visual tension (thinner, brighter, higher-frequency vibration) and raise pitch/timbre brightness. Small, controlled stretches should feel precise.
- **Flick / pluck**: Detect high acceleration or sudden velocity spike along the thread axis (or perpendicular). On detection:
  - Send a traveling spark/particle burst from the pluck point along the thread
  - Trigger a sonic excitation (pluck, bow, or impulse)
  - Briefly boost visual vibration amplitude
- Additional optional gestures: twist (for modulation), gather (to mute or damp), open-hand dismiss, two-hand stretch for macro control.
- All gesture detection must be robust to tracking noise; use hysteresis and short temporal windows.

## Visual System

### Rendering
- Primary render path: GPU-accelerated (GLSL MAT or Geometry COMP + GLSL).
- Each thread rendered as a thin, glowing line or ribbon with:
  - Dynamic thickness inversely proportional to tension
  - Emissive color that shifts with tension, energy, and age (e.g., cool white → warm gold under high tension, or user-definable palette)
  - Subtle perpendicular vibration / wave displacement driven by excitation energy
  - Soft additive blending and optional bloom / glow post-process
- Sparks: traveling particles or UV-animated emissive streaks that propagate along the thread at controllable speed, with size, brightness, and trail decay.
- Depth and spatial presence: slight Z-offset, soft shadows or ambient occlusion hints, and camera-relative perspective so threads feel suspended in the air in front of the performer.
- Background: dark or lightly textured environment that emphasizes the luminous threads. Optional subtle volumetric light or dust motes that interact with thread energy.

### Performance Targets
- Stable 60 fps on a mid-to-high-end GPU (RTX 3060 / equivalent or better) with 20+ active threads, particles, and post-processing.
- Minimize CPU Python in the critical path; prefer CHOPs, SOPs, and GLSL.

## Audio System

### Synthesis
- Each thread is a playable string with physical-modeling or high-quality sample-based excitation.
- Recommended approach: Karplus-Strong or waveguide synthesis (via Python, C++ CHOP, or external engine such as Pure Data / SuperCollider bridged via OSC) or carefully tuned additive/wavetable synthesis inside TouchDesigner.
- Parameters modulated in real time:
  - Pitch primarily from rest length (longer = lower) with optional microtonal or just-intonation mapping
  - Tension stretches pitch upward and brightens timbre
  - Pluck strength and position affect attack, brightness, and harmonic content
  - Damping from low velocity or explicit damp gesture
- Spatialization: pan or simple 3D positioning based on average thread location in the interaction volume. Optional binaural or multi-speaker support via OSC to an external spatializer.
- Master mix: soft limiting, gentle reverb/space, and ability to route individual threads or groups to separate channels.

### Feel
- The accumulating threads should create harmonic density and evolving resonance. Provide optional global “body” resonance or sympathetic string simulation so nearby threads subtly excite one another.

## Architecture & Implementation Guidance

### Recommended Operator Structure (high-level)
1. **Input**: Video Device In → MediaPipe Hands (Python or plugin) → landmark CHOPs
2. **Tracking cleanup**: Filter, Select, Math CHOPs for smoothing, velocity, acceleration, confidence
3. **Gesture & Logic**: Python DAT or CHOP Execute for thread management, gesture detection, and state machine. Keep heavy logic out of the cook path where possible; use event-driven updates.
4. **Thread data**: Table DAT or structured storage of active threads (endpoints, rest length, tension, energy, ID, parameters)
5. **Visual**: Geometry COMP or GLSL that instances or draws lines from thread data; particle system for sparks
6. **Audio**: Parallel synthesis path (CHOPs → Audio Device Out or OSC)
7. **UI / Debug**: Simple control panel for thresholds, max threads, visual style, audio gain, and recording/export of performances

### Robustness Requirements
- Graceful degradation when hands leave frame or tracking drops (threads freeze, fade, or gently damp rather than snap)
- Occlusion handling and hand re-identification
- Calibration mode for camera distance and interaction volume size
- Save/load of thread configurations and presets
- OSC/MIDI input for external control and output for recording or further processing

## Deliverables
- Clean, well-commented TouchDesigner .toe (or modular .tox components)
- Python modules for tracking post-processing and gesture logic
- GLSL shaders for thread rendering and sparks
- Basic documentation: setup instructions, gesture reference, performance notes, and parameter descriptions
- Optional: short demo recording and preset bank

## Aesthetic & Experiential Goals

The system should feel precise yet magical. A small, deliberate stretch should produce clear visual and sonic tension. A flick should send visible energy racing along the thread. As threads accumulate, the performer should feel they are building and playing a living instrument suspended in the air in front of them. Prioritize low latency, visual clarity, and sonic responsiveness over unnecessary complexity.

Implement with production-grade stability, clear modular structure, and real-time performance as non-negotiable requirements.

---

*This prompt is self-contained, technically precise, and actionable for an experienced TouchDesigner + real-time interactive systems engineer. Adjust thresholds, visual style, and synthesis approach during implementation based on testing with the target hardware and performance context.*
