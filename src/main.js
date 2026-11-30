
const $ = id => document.getElementById(id);

const buttons = [
  "openBtn",
  "openCADBtn",
  "searchBtn",
  "previousMatchBtn",
  "nextMatchBtn",
  "prevBtn",
  "nextBtn",
  "fitCADBtn"
];

buttons.forEach(id => {
  const button = $(id);

  if (!button) {
    console.error("Missing button:", id);
    return;
  }

  button.addEventListener("click", () => {
    console.log("Button working:", id);
    alert(id + " button is working!");
  });
});

console.log("PDF MASTER PRO button test loaded.");
