// Apply the preference before the first paint, including on the sign-in page.
(() => {
  const key = "placement-desk-theme";
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const choices = ["system", "light", "dark"];
  let preference = "system";

  function apply(value) {
    preference = choices.includes(value) ? value : "system";
    const dark = preference === "dark" || (preference === "system" && system.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const select = document.getElementById("theme-choice");
    if (select) select.value = preference;
  }

  try { preference = localStorage.getItem(key); } catch { /* A tab can still use a theme without storage. */ }
  apply(preference);
  system.addEventListener("change", () => apply(preference));
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
  document.addEventListener("DOMContentLoaded", () => {
    const select = document.getElementById("theme-choice");
    select.value = preference;
    select.addEventListener("change", () => {
      apply(select.value);
      try { localStorage.setItem(key, preference); } catch { /* Keep the selection for this visit. */ }
    });
  });
})();
