import Script from "next/script";

/**
 * Mount once from src/app/layout.tsx, inside <body> and before {children}.
 * The beforeInteractive script applies the saved appearance before the first
 * app paint, avoiding a Light -> Dark flash after refresh.
 */
export default function AppearanceBootstrap() {
  return (
    <Script
      id="scessaai-appearance-bootstrap"
      strategy="beforeInteractive"
      dangerouslySetInnerHTML={{
        __html: `
(function () {
  var STORAGE_KEY = "scessaai-settings-sheet-v1";
  var QUERY = "(prefers-color-scheme: dark)";
  var media = window.matchMedia ? window.matchMedia(QUERY) : null;
  var root = document.documentElement;

  function readChoice() {
    try {
      var saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
      var choice = saved && typeof saved.appearanceTheme === "string"
        ? saved.appearanceTheme
        : "System default";
      return choice === "Dark" || choice === "Light" ? choice : "System default";
    } catch (_) {
      return "System default";
    }
  }

  function applyAppearance() {
    var choice = readChoice();
    var resolved = choice === "Dark"
      ? "Dark"
      : choice === "Light"
        ? "Light"
        : media && media.matches
          ? "Dark"
          : "Light";

    root.setAttribute("data-scessaai-app-theme", resolved);
    root.style.colorScheme = resolved === "Dark" ? "dark" : "light";
    root.style.setProperty("--scessaai-font-family", '"Apostrophe Sans", Arial, sans-serif');
    root.style.setProperty("--scessaai-font-style", "normal");
  }

  applyAppearance();

  if (media) {
    var handleSystemChange = function () {
      if (readChoice() === "System default") applyAppearance();
    };
    if (media.addEventListener) media.addEventListener("change", handleSystemChange);
    else if (media.addListener) media.addListener(handleSystemChange);
  }

  window.addEventListener("storage", function (event) {
    if (!event.key || event.key === STORAGE_KEY) applyAppearance();
  });
})();
        `,
      }}
    />
  );
}