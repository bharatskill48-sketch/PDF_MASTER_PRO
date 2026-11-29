
const THEME_KEY = "pdfMasterProTheme";

export function setupTheme() {
  const savedTheme =
    localStorage.getItem(THEME_KEY) || "light";

  applyTheme(savedTheme);

  function applyTheme(theme) {
    document.body.classList.toggle(
      "dark-theme",
      theme === "dark"
    );

    localStorage.setItem(THEME_KEY, theme);
  }

  function toggleTheme() {
    const isDark =
      document.body.classList.contains("dark-theme");

    applyTheme(isDark ? "light" : "dark");
  }

  return {
    toggleTheme,
    setTheme: applyTheme,

    getTheme() {
      return document.body.classList.contains("dark-theme")
        ? "dark"
        : "light";
    }
  };
}
