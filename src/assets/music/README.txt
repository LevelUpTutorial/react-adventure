Drop-in Background Music Folder (src/assets/music/)
===================================================

Drop audio tracks directly into this folder to automatically replace the
procedural background soundtrack for any location (no code changes needed).

Supported Formats
-----------------
  .mp3, .m4a, .ogg, .opus, .wav

Naming Scheme (case-insensitive)
--------------------------------
  <location>.<ext>
  <location>_<label>.<ext>
  <location>-<label>.<ext>

Valid <location> prefixes:
  title, city, act1, act2, act3, act4, act5, act6, act7, act8

Examples:
  title.mp3
  title_main_theme.m4a
  title-overture_01.ogg
  city.mp3
  city_hearthvale_01.ogg
  act1_plains_01.mp3
  act1_plains_02.mp3
  act3-frostspire.opus
  act8_eclipse_gate.m4a

Behavior by Track Count
-----------------------
  0 tracks : Automatically uses the built-in procedural Web Audio soundtrack
             for city and act1..act8 (keeps the Title Screen silent for title).
  1 track  : Streams and loops seamlessly with an equal-power crossfade overlap.
  2+ tracks: Plays in a non-repeating shuffled rotation with smooth crossfades,
             picking a fresh track each time you re-enter that location.

Files that do not match the naming scheme above (including this README) are
safely ignored.
