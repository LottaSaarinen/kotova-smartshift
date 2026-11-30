import type { Area, Frequency, ServiceType, VisitStatus, CustomerStatus, LogEventType } from "./types";

/** Finnish UI labels. Kept in the domain package so tests and UI share one source. */
export const AREA_LABELS: Record<Area, string> = {
  tapiola: "Tapiola",
  matinkyla: "Matinkylä",
  leppavaara: "Leppävaara",
  westend: "Westend",
  kirkkonummi: "Kirkkonummi",
  veikkola: "Veikkola",
  helsinki: "Helsinki",
};

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  home_regular: "Säännöllinen kotisiivous",
  one_off: "Kertasiivous",
  move_out: "Muuttosiivous",
  windows: "Ikkunanpesu",
  office: "Toimistosiivous",
};

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  weekly: "Viikoittain",
  biweekly: "Joka toinen viikko",
  monthly: "Kuukausittain",
  one_off: "Kertaluonteinen",
};

export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  planned: "Suunniteltu",
  in_progress: "Käynnissä",
  completed: "Suoritettu",
  cancelled: "Peruttu",
  needs_reassignment: "Odottaa uudelleenjärjestelyä",
};

export const CUSTOMER_STATUS_LABELS: Record<CustomerStatus, string> = {
  active: "Aktiivinen",
  paused: "Tauolla",
  ended: "Päättynyt",
};

export const LOG_EVENT_LABELS: Record<LogEventType, string> = {
  visit_created: "Työvuoro luotu",
  visit_updated: "Työvuoroa muokattu",
  employee_changed: "Työntekijä vaihdettu",
  absence_reported: "Poissaolo ilmoitettu",
  exception_resolved: "Poikkeama ratkaistu",
  exception_waiting: "Poikkeama odottaa",
  visit_cancelled: "Käynti peruttu",
  visit_started: "Käynti aloitettu",
  visit_completed: "Käynti suoritettu",
  actual_time_recorded: "Toteutunut työaika kirjattu",
  customer_updated: "Asiakastietoja muokattu",
  demo_reset: "Demotiedot palautettu",
};
