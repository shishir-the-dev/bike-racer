// Central physics tuning parameters, track constants, and sunset palette presets

export const PHYSICS = {
  FIXED_DT: 1 / 120,
  MAX_FRAME_DT: 0.05,
  GRAVITY: 24.5,

  // Speed & propulsion
  BASE_MAX_SPEED: 38.0,        // m/s (~137 km/h)
  PEDAL_ACCEL: 12.2,           // m/s^2 at low-mid speed
  PEDAL_TAPER_SPEED: 25.0,     // pedaling tapers above this speed
  BRAKE_DECEL: 18.5,           // m/s^2
  ROLLING_RESIST: 0.0095,
  AERO_DRAG: 0.0072,
  TUCK_DRAG_MULT: 0.76,        // aero reduction when tucked at speed
  TUCK_SPEED_THRESHOLD: 15.0,  // m/s

  // Steering & grip
  STEER_RATE_LOW: 2.35,        // rad/s
  STEER_RATE_HIGH: 1.05,       // rad/s at top speed
  LATERAL_GRIP_DIRT: 11.5,
  LATERAL_GRIP_WOOD: 12.8,
  LATERAL_GRIP_BERM: 14.5,
  LATERAL_GRIP_SCREE: 7.4,
  BERM_ASSIST_FACTOR: 0.42,    // natural carving pull inside banked berms
  MAX_HEADING_OFFSET: 1.18,    // rad allowed yaw relative to track tangent before forced edge-recovery/crash

  // Bunny-hop & suspension
  HOP_IMPULSE: 8.6,            // base jump impulse (m/s)
  HOP_PRELOAD_BONUS: 2.9,      // extra impulse when fully preloaded
  HOP_PRELOAD_TIME: 0.28,      // seconds to reach full preload
  COYOTE_TIME: 0.14,           // grace window after cresting a lip
  FORK_TRAVEL: 0.22,           // visual suspension travel (m)
  FORK_STIFFNESS: 92.0,
  FORK_DAMPING: 12.5,

  // Airborne pitch & landing evaluation
  AIR_PITCH_SPEED: 2.55,       // rad/s
  AIR_PITCH_DAMPING: 5.5,
  AIR_STEER_YAW: 0.55,         // subtle whip control
  LANDING_CLEAN_DEG: 16.5,     // smooth landing & speed bonus
  LANDING_ROUGH_DEG: 30.0,     // hard thud, camera jolt, speed bleed
  LANDING_CRASH_DEG: 36.0,     // steep nose-dive / loop-out crash
  CLEAN_LANDING_BOOST: 1.8,    // m/s flow bonus

  // Track boundaries & crash/reset
  CLIFF_DROP_OFFSET: 2.8,      // how far past edge width triggers falling off
  CRASH_AUTO_RESET_TIME: 1.75, // seconds of tumble before respawn
  FALL_RESET_DROP: 18.0,       // vertical drop below track before reset
};

export const CAMERA = {
  FOV_BASE: 60,
  FOV_MAX: 82,
  CHASE_DIST: 5.8,
  CHASE_HEIGHT: 2.55,
  LOOK_AHEAD: 7.5,
  POS_STIFFNESS: 9.5,
  LOOK_STIFFNESS: 14.0,
  SHAKE_SPEED_GAIN: 0.065,
  ORBIT_RADIUS: 7.4,
  ORBIT_HEIGHT: 2.75,
  ORBIT_SPEED: 0.16,
};

export const TRACK_CONFIG = {
  TOTAL_SAMPLES: 620,          // high-resolution centerline points
  STEP_LENGTH: 2.05,           // meters per sample (~1270m total ridge run)
  RIDGE_TOP_HALF_WIDTH: 4.8,   // nominal trail half-width
  START_ELEVATION: 256,        // local meters above cloud valley floor (display adds 3584m summit)
  DISPLAY_BASE_ALTITUDE: 3584, // valley reference altitude in meters for HUD realism
  CHECKPOINT_COUNT: 6,
  SEED: 20261231,
};

export const PALETTE = {
  // Golden-hour amber sky & atmosphere
  sunColor: 0xffa654,
  sunDirection: { x: -0.68, y: 0.145, z: -0.72 }, // low ahead-left dramatic side/backlighting
  skyZenith: 0x262040,
  skyMid: 0x7c3e52,
  skyHorizon: 0xf17b37,
  skyGlow: 0xffcb74,
  fogColor: 0xb95f3c,
  fogDensity: 0.00145,

  // Materials
  rockDark: 0x3b3538,
  rockWarm: 0x624d43,
  dirt: 0x5c4738,
  wood: 0x6e4e35,
  pineDark: 0x243026,
  flareCore: 0xff6229,
  bikeFrame: 0xd94b2b,
  bikeDark: 0x1c1e22,
  forkGold: 0xc9964a,
  riderJersey: 0xe6ddd3,
  riderPants: 0x22262d,
  helmetColor: 0x1f2328,
};

export const STORAGE_KEYS = {
  BEST_TIME: 'ridgefall_best_time_v1',
  BEST_SPLITS: 'ridgefall_best_splits_v1',
  MUTED: 'ridgefall_muted_v1',
};
