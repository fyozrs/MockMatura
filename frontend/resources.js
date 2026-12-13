// =====================================================================
// Resources tab ("Ресурси"): subjects are titles that drop down; folders open further; links are bullet points.
//
// Two kinds of entries:
//   Folder: { name: "Алгебра", items: [ ...more folders or links... ] }
//   Link:   { name: "Квадратни равенки (видео)", url: "https://...", note: "optional short description" }
//
// Optional on a subject: icon: "📐" (shown before its title).
// Folders show in the order written here. An empty folder says that there is nothing in it yet.
//
// To add something, just say e.g.:
//   "Add a folder Изводи in Математика › Анализа"
//   "Add a link 'Изводи — објаснување' https://... to Математика › Анализа › Изводи"
// =====================================================================

window.RESOURCES = [
  {
    name: "Математика",
    icon: "📐",
    items: [
      { name: "Алгебра", items: [] },
      { name: "Геометрија", items: [] },
      { name: "Тригонометрија", items: [] },
      { name: "Функции и анализа", items: [] },
      { name: "Веројатност и статистика", items: [] },
      { name: "Формули", items: [] },
    ],
  },
  {
    name: "Македонски јазик",
    icon: "📖",
    items: [
      { name: "Граматика и правопис", items: [] },
      { name: "Литература", items: [] },
      { name: "Есеј", items: [] },
    ],
  },
  {
    name: "Англиски јазик",
    icon: "🔤",
    items: [
      { name: "Grammar", items: [] },
      { name: "Vocabulary", items: [] },
      { name: "Reading", items: [] },
      { name: "Writing", items: [] },
    ],
  },
];
