// v1.8.4: Heltec hold-off decisions (no Arduino). Shared by main.cpp and firmware/test/host_test.cpp.
//
// A second, lower battery level on top of repeat on/off: the T-SIM holds HELTEC_RST_PIN (GPIO1)
// LOW through deep sleep while the cell recharges. Defaults ho=0 so 1.8.3 behaviour is unchanged.
#pragma once
#include <string.h>
#ifndef __cplusplus
#include <stdbool.h>
#endif

#define HOLD_MIN_RATIO   1.10f
#define HOLD_HLO_MIN     3.0f
#define HOLD_HHI_MAX     4.3f
#define HOLD_HLO_DEF     3.30f
#define HOLD_HHI_DEF     3.70f
#define HOLD_USB_MIN     2.5f    // same floor as pwrCheck: below this is USB / no reading
#define HOLD_REHOLD_MARGIN 0.05f // after a manual RELEASE of a battery hold, skip re-hold until above hlo + this, or one check

#define HOLD_ACT_NONE     0
#define HOLD_ACT_ASSERT   1      // enter battery hold
#define HOLD_ACT_RELEASE  2      // release a battery hold (voltage recovered, or ho turned off)

#define HOLD_REASON_NONE     0
#define HOLD_REASON_BATTERY  1
#define HOLD_REASON_MANUAL   2

#define HOLD_CLI_MSG  "heltec held in reset"
#define HOLD_REFUSE_MSG "Heltec is held in reset (low battery hold-off); release it first"

static inline const char *holdReasonStr(int r) {
  if (r == HOLD_REASON_BATTERY) return "battery";
  if (r == HOLD_REASON_MANUAL) return "manual";
  return "";
}

static inline int holdReasonFromStr(const char *s) {
  if (s && !strcmp(s, "battery")) return HOLD_REASON_BATTERY;
  if (s && !strcmp(s, "manual")) return HOLD_REASON_MANUAL;
  return HOLD_REASON_NONE;
}

// hhi >= hlo * 1.10 (same -0.005 tolerance as repeat ON/OFF), hlo >= 3.0, hhi <= 4.3,
// and hlo strictly below the repeat-off threshold lo.
static inline bool holdValidate(float hlo, float hhi, float lo) {
  if (!(hhi >= hlo * HOLD_MIN_RATIO - 0.005f)) return false;
  if (hlo < HOLD_HLO_MIN || hhi > HOLD_HHI_MAX) return false;
  if (!(hlo < lo)) return false;
  return true;
}

typedef struct HoldIn {
  int ho;        // 0/1 auto hold-off enable
  float hlo;
  float hhi;
  float v;       // calibrated idle battery volts
  int held;      // currently held?
  int reason;    // HOLD_REASON_*
  int suppress;  // skip one auto-assert (after RELEASE of a battery hold while still below hlo)
} HoldIn;

// Battery-hold action only. Manual hold is never auto-released (RELEASE command only).
// USB / invalid voltage (v < HOLD_USB_MIN) never asserts and never auto-releases.
static inline int holdDecide(const HoldIn *in) {
  if (!in) return HOLD_ACT_NONE;
  if (in->v < HOLD_USB_MIN) return HOLD_ACT_NONE;
  if (in->held && in->reason == HOLD_REASON_MANUAL) return HOLD_ACT_NONE;
  if (in->held && in->reason == HOLD_REASON_BATTERY) {
    if (!in->ho) return HOLD_ACT_RELEASE;
    if (in->v >= in->hhi) return HOLD_ACT_RELEASE;
    return HOLD_ACT_NONE;
  }
  if (in->held) return HOLD_ACT_NONE;
  if (!in->ho) return HOLD_ACT_NONE;
  if (in->suppress) return HOLD_ACT_NONE;
  if (in->v < in->hlo) return HOLD_ACT_ASSERT;
  return HOLD_ACT_NONE;
}

// After a RELEASE of a battery hold while v is still below hlo: skip re-hold for one
// pwrCheck cycle, or until voltage rises above hlo + HOLD_REHOLD_MARGIN.
static inline int holdWantSuppress(int was_battery, float v, float hlo) {
  if (!was_battery) return 0;
  if (v < HOLD_USB_MIN) return 0;
  return (v < hlo + HOLD_REHOLD_MARGIN) ? 1 : 0;
}

// Consume the one-shot suppress after a check has observed it, or once v has recovered.
static inline int holdSuppressNext(int suppress, float v, float hlo) {
  if (!suppress) return 0;
  if (v >= hlo + HOLD_REHOLD_MARGIN) return 0;
  return 0;  // one battery-check cycle
}
