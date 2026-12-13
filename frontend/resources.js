// =====================================================================
// Resources tab ("Ресурси"): each section is a title that drops down into a bullet list of links.
//
// A link:  { name: "Збирка задачи (2020–2023)", url: "https://...", note: "optional short description" }
// A section can also hold a folder, which opens further:  { name: "Видеа", items: [ ...links... ] }
// Optional on a section: icon: "📐" (shown before its title). Everything shows in the order written here.
//
// To add something, just say e.g.:
//   "Add a link 'Изводи — објаснување' https://... to Математика"
//   "Add a section Физика with these links: ..."
// =====================================================================

// Official documents from the State Examination Centre / Bureau for Development of Education
const MATURA = "http://www.matura.gov.mk/data_files/state_graduate/mk/";

window.RESOURCES = [
  {
    name: "Државна матура — општо",
    icon: "📋",
    items: [
      {
        name: "Сите тестови и документи за државна матура",
        url: "http://www.matura.gov.mk/documents.aspx?language=MK&page=O6dtQQpiV3o=",
        note: "matura.gov.mk: тестови и клучеви од сите години, концепција, пријави, испитни програми",
      },
      {
        name: "Правила за полагање на матурските испити (2026)",
        url: MATURA + "2008_11-%d0%9f%d1%80%d0%b0%d0%b2%d0%b8%d0%bb%d0%b0%20%d0%b7%d0%b0%20%d0%bf%d0%be%d0%bb%d0%b0%d0%b3%d0%b0%d1%9a%d0%b5%20%d0%bd%d0%b0%20%d0%bc%d0%b0%d1%82%d1%83%d1%80%d1%81%d0%ba%d0%b8%d1%82%d0%b5%20%d0%b8%d1%81%d0%bf%d0%b8%d1%82%d0%b8%20-%202026%20-%20MAK.docx",
        note: "Што смееш и што не смееш на испитот (Word документ)",
      },
      {
        name: "Мерки при нарушување на правилата (2026)",
        url: MATURA + "0422_Matura%20Pravila%20MKD_2026.pdf",
        note: "Што следува ако се прекршат правилата (PDF)",
      },
    ],
  },
  {
    name: "Македонски јазик",
    icon: "📖",
    items: [
      {
        name: "Испитна програма — Македонски јазик и литература",
        url: MATURA + "1432_2827_Makedonski_jazik_i_literatura_2023%20(1).pdf",
        note: "Официјално: што се испитува на матурата (PDF)",
      },
      {
        name: "Упатство за пишување текст со зададени насоки",
        url: MATURA + "4841_%d0%a3%d0%bf%d0%b0%d1%82%d1%81%d1%82%d0%b2%d0%be%20%d0%b7%d0%b0%20%d0%bf%d0%b8%d1%88%d1%83%d0%b2%d0%b0%d1%9a%d0%b5%20%d1%82%d0%b5%d0%ba%d1%81%d1%82%20%d1%81%d0%be%20%d0%b7%d0%b0%d0%b4%d0%b0%d0%b4%d0%b5%d0%bd%d0%b8%20%d0%bd%d0%b0%d1%81%d0%be%d0%ba%d0%b8.doc",
        note: "Официјално упатство за есејот (Word документ)",
      },
      {
        name: "Сугестии за подобри одговори во делот Пишување",
        url: MATURA + "0952_primeri-%20MAKEDONSKI-KOREGIRANI.pdf",
        note: "Примери од matura.gov.mk (PDF)",
      },
      { name: "Збирка задачи од матура (2022–2023)", url: MATURA + "1947_MATURA_Makedonski_jazik_i_literatura_2022-2023.pdf", note: "matura.gov.mk (PDF)" },
      { name: "Збирка задачи од матура (2020–2021)", url: MATURA + "1909_MATURA_Makedonski_jazik_i_literatura_2020-2021.pdf", note: "matura.gov.mk (PDF)" },
      { name: "Збирка задачи од матура (2016–2019)", url: MATURA + "1819_MATURA_Makedonski_jazik_i_literatura_2016-2019.pdf", note: "matura.gov.mk (PDF)" },
      {
        name: "Македонски јазик и литература",
        url: "https://makedonskijazik.mk/",
        note: "Граматика, правопис, анализи на дела, биографии на автори, вежби и е-тестови за матура",
      },
      {
        name: "Македонски јазичен портал",
        url: "https://www.makedonski.info/",
        note: "Дигитален речник, правопис и корпус на македонскиот јазик",
      },
      {
        name: "Институт за македонски јазик „Крсте Мисирков“",
        url: "http://www.imj.ukim.edu.mk/",
        note: "Научна институција за македонскиот јазик",
      },
      {
        name: "Е-учебници (гимназиско образование)",
        url: "https://e-ucebnici.mon.gov.mk/",
        note: "Официјални учебници од МОН за прва до четврта година",
      },
    ],
  },
  {
    name: "Математика",
    icon: "📐",
    items: [
      {
        name: "Испитна програма — Математика",
        url: MATURA + "1730_4935_Ispitna_programa_Matematika_Drzavna_matura.pdf",
        note: "Официјално: кои теми се испитуваат на матурата (PDF)",
      },
      { name: "Збирка задачи од матура (2020–2023)", url: MATURA + "4219_MATURA_Matematika_2020-2023.pdf", note: "matura.gov.mk (PDF)" },
      { name: "Збирка задачи од матура (2016–2019)", url: MATURA + "5634_MATURA_Matematika_2016-2019.pdf", note: "matura.gov.mk (PDF)" },
      {
        name: "Е-учебници (гимназиско образование)",
        url: "https://e-ucebnici.mon.gov.mk/",
        note: "Официјални учебници од МОН за прва до четврта година",
      },
      {
        name: "GeoGebra",
        url: "https://www.geogebra.org/calculator",
        note: "Цртање графици, геометрија и проверка на решенија",
      },
      {
        name: "Desmos",
        url: "https://www.desmos.com/calculator",
        note: "Графички калкулатор за функции",
      },
      {
        name: "Khan Academy",
        url: "https://www.khanacademy.org/math",
        note: "Видеа и вежби по сите теми (на англиски)",
      },
    ],
  },
  {
    name: "Англиски јазик",
    icon: "🔤",
    items: [
      {
        name: "Испитна програма — Англиски јазик",
        url: MATURA + "1155_Ispitna%20programa_Angliski%20jazik_Drzavna%20matura.pdf",
        note: "Официјално: што се испитува на матурата (PDF)",
      },
      {
        name: "Информација за англиски јазик",
        url: MATURA + "1534_%d0%98%d0%9d%d0%a4%d0%9e%d0%a0%d0%9c%d0%90%d0%a6%d0%98%d0%88%d0%90%20%d0%97%d0%90%20%d0%90%d0%9d%d0%93%d0%9b%d0%98%d0%a1%d0%9a%d0%98%20%d0%88%d0%90%d0%97%d0%98%d0%9a%202021%20%d0%93%d0%9e%d0%94%d0%98%d0%9d%d0%90.pdf",
        note: "Изглед на тестот, од matura.gov.mk (PDF)",
      },
      {
        name: "Модел задача — писмо",
        url: MATURA + "2003_writing.pdf",
        note: "Пример за делот Writing (PDF)",
      },
      {
        name: "Инструкции за оценување на писмената интеракција",
        url: MATURA + "4040_nasokimak.pdf",
        note: "Како се оценува писмото (PDF)",
      },
      { name: "Збирка задачи од матура (2023)", url: MATURA + "2338_MATURA_Angliski_jazik_2023.pdf", note: "matura.gov.mk (PDF)" },
      { name: "Збирка задачи од матура (август 2022)", url: MATURA + "2311_MATURA_Angliski_jazik_avgust_2022.pdf", note: "matura.gov.mk (PDF)" },
      { name: "Збирка задачи од матура (јуни 2022)", url: MATURA + "2248_MATURA_Angliski_jazik_juni_2022.pdf", note: "matura.gov.mk (PDF)" },
      { name: "Збирка задачи од матура (2020–2021)", url: MATURA + "2203_MATURA_Angliski_jazik_2020_2021.pdf", note: "matura.gov.mk (PDF)" },
      { name: "Збирка задачи од матура (2016–2019)", url: MATURA + "2137_MATURA_Angliski_jazik_2016_2019.pdf", note: "matura.gov.mk (PDF)" },
      {
        name: "BBC Learning English",
        url: "https://www.bbc.co.uk/learningenglish",
        note: "Граматика, вокабулар и вежби со слушање",
      },
      {
        name: "Write & Improve (Cambridge)",
        url: "https://writeandimprove.com/",
        note: "Бесплатна повратна информација за твојот есеј или писмо",
      },
      {
        name: "Cambridge Dictionary",
        url: "https://dictionary.cambridge.org/",
        note: "Речник со значења, изговор и примери",
      },
    ],
  },
];
