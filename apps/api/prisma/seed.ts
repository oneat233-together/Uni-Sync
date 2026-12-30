/**
 * prisma/seed.ts — loads REAL registry + demo academics rows into Supabase.
 * Run after database migrations have been applied:
 *   npm run db:seed
 */

import "dotenv/config";
import { PrismaClient, ExecutionMode } from "@prisma/client";

const db = new PrismaClient();

type SeedSoftware = [name: string, category: string, tier: 0 | 1, mode: ExecutionMode, provider: string, fallbackName: string | null, fallbackUrl: string | null];

const REGISTRY: SeedSoftware[] = [
  // Tier 0 — universal fresher suite (launches in-browser, zero installs)
  ["Microsoft Word", "Universal Core", 0, "browser_office", "https://www.microsoft.com/microsoft-365/word", "ONLYOFFICE Docs", "https://onlyoffice.com"],
  ["Microsoft PowerPoint", "Universal Core", 0, "browser_office", "https://www.microsoft.com/microsoft-365/powerpoint", "Google Slides", "https://slides.google.com"],
  ["Microsoft Excel", "Universal Core", 0, "browser_office", "https://www.microsoft.com/microsoft-365/excel", "Google Sheets", "https://sheets.google.com"],
  ["Microsoft OneNote", "Universal Core", 0, "doc_collab", "https://www.onenote.com", "Google Docs", "https://docs.google.com"],
  ["Microsoft Access", "Universal Core", 0, "remote_host", "https://www.microsoft.com/microsoft-365/access", "SQLite Browser", "https://sqlitebrowser.org"],
  ["Microsoft Publisher", "Universal Core", 0, "remote_host", "https://www.microsoft.com/microsoft-365/publisher", "Canva", "https://www.canva.com"],
  ["Microsoft Visio", "Universal Core", 0, "remote_host", "https://www.microsoft.com/microsoft-365/visio", "Draw.io", "https://app.diagrams.net"],
  ["Google Docs", "Universal Core", 0, "doc_collab", "https://docs.google.com", null, null],
  ["Google Slides", "Universal Core", 0, "doc_collab", "https://slides.google.com", null, null],
  ["Google Sheets", "Universal Core", 0, "doc_collab", "https://sheets.google.com", null, null],
  ["WPS Office", "Universal Core", 0, "browser_office", "https://www.wps.com", "LibreOffice", "https://www.libreoffice.org"],
  ["LibreOffice", "Universal Core", 0, "browser_office", "https://www.libreoffice.org", null, null],
  ["Adobe Acrobat", "Universal Core", 0, "doc_collab", "https://www.adobe.com/acrobat", "PDF24 Tools", "https://tools.pdf24.org"],
  ["PDF Merger & Compressor", "Universal Core", 0, "doc_collab", "https://tools.pdf24.org", null, null],
  ["Draw.io", "Universal Core", 0, "doc_collab", "https://app.diagrams.net", null, null],
  ["Canva", "Universal Core", 0, "doc_collab", "https://www.canva.com", null, null],
  ["Zotero", "Universal Core", 0, "doc_collab", "https://www.zotero.org", "Mendeley", "https://www.mendeley.com"],
  ["Mendeley", "Universal Core", 0, "doc_collab", "https://www.mendeley.com", null, null],
  ["Grammarly", "Universal Core", 0, "doc_collab", "https://www.grammarly.com", "LanguageTool", "https://languagetool.org"],
  ["Notepad++", "Universal Core", 0, "browser_ide", "https://notepad-plus-plus.org", "Monaco Web Editor", "https://microsoft.github.io/monaco-editor"],

  // Tier 1 — Engineering
  ["AutoCAD", "Engineering", 1, "remote_host", "https://www.autodesk.com/products/autocad", "Onshape", "https://www.onshape.com"],
  ["AutoCAD Civil 3D", "Engineering", 1, "remote_host", "https://www.autodesk.com/products/civil-3d", "FreeCAD Web", "https://freecadweb.org"],
  ["MATLAB", "Engineering", 1, "remote_host", "https://www.mathworks.com/products/matlab", "GNU Octave Online", "https://octave-online.net"],
  ["Simulink", "Engineering", 1, "remote_host", "https://www.mathworks.com/products/simulink", "Scilab", "https://www.scilab.org"],
  ["SolidWorks", "Engineering", 1, "remote_host", "https://www.solidworks.com", "Onshape", "https://www.onshape.com"],
  ["ANSYS", "Engineering", 1, "remote_host", "https://www.ansys.com", "SimScale", "https://www.simscale.com"],
  ["Proteus", "Engineering", 1, "remote_host", "https://www.labcenter.com", "EasyEDA", "https://easyeda.com"],
  ["Multisim", "Engineering", 1, "remote_host", "https://www.ni.com/en/shop/electronic-test-instrumentation", "CircuitVerse", "https://circuitverse.org"],
  ["KiCad", "Engineering", 1, "remote_host", "https://www.kicad.org", "EasyEDA", "https://easyeda.com"],
  ["ETAP", "Engineering", 1, "remote_host", "https://etap.com", "Falstad Circuits", "https://www.falstad.com/circuit"],
  ["LabVIEW", "Engineering", 1, "remote_host", "https://www.ni.com/en/shop/labview", "Wokwi", "https://wokwi.com"],
  ["Arduino IDE", "Engineering", 1, "browser_ide", "https://www.arduino.cc/en/software", "Wokwi Simulator", "https://wokwi.com"],
  ["TIA Portal", "Engineering", 1, "remote_host", "https://www.siemens.com", "OpenPLC", "https://www.openplc.org"],
  ["SAP2000", "Engineering", 1, "remote_host", "https://www.csiamerica.com", "SkyCiv", "https://skyciv.com"],
  ["ETABS", "Engineering", 1, "remote_host", "https://www.csiamerica.com", "SkyCiv", "https://skyciv.com"],
  ["STAAD.Pro", "Engineering", 1, "remote_host", "https://www.bentley.com", "SkyCiv", "https://skyciv.com"],
  ["PVsyst", "Engineering", 1, "remote_host", "https://www.pvsyst.com", "NREL PVWatts", "https://pvwatts.nrel.gov"],
  ["Aspen Plus", "Engineering", 1, "remote_host", "https://www.aspentech.com", "DWSIM", "https://dwsim.org"],
  ["Microsoft Project", "Engineering", 1, "remote_host", "https://www.microsoft.com/microsoft-365/project", "OpenProject", "https://www.openproject.org"],

  // Tier 1 — Built Environment
  ["Revit", "Built Environment", 1, "remote_host", "https://www.autodesk.com/products/revit", "Blender", "https://www.blender.org"],
  ["ArchiCAD", "Built Environment", 1, "remote_host", "https://graphisoft.com", "Blender", "https://www.blender.org"],
  ["SketchUp", "Built Environment", 1, "remote_host", "https://www.sketchup.com", "SketchUp Free", "https://app.sketchup.com"],
  ["Primavera P6", "Built Environment", 1, "remote_host", "https://www.oracle.com/primavera", "OpenProject", "https://www.openproject.org"],
  ["Lumion", "Built Environment", 1, "remote_host", "https://lumion.com", "Blender", "https://www.blender.org"],
  ["V-Ray", "Built Environment", 1, "remote_host", "https://www.chaos.com", "Blender Cycles", "https://www.blender.org"],
  ["3ds Max", "Built Environment", 1, "remote_host", "https://www.autodesk.com/products/3ds-max", "Blender", "https://www.blender.org"],
  ["Rhino 3D", "Built Environment", 1, "remote_host", "https://www.rhino3d.com", "Planner 5D", "https://planner5d.com"],
  ["Bluebeam Revu", "Built Environment", 1, "remote_host", "https://www.bluebeam.com", "PDF24 Tools", "https://tools.pdf24.org"],
  ["Navisworks", "Built Environment", 1, "remote_host", "https://www.autodesk.com/products/navisworks", "Blender", "https://www.blender.org"],

  // Tier 1 — Applied Sciences & Health
  ["VS Code", "Applied Sciences & Health", 1, "browser_ide", "https://code.visualstudio.com", "Monaco Web IDE", "https://microsoft.github.io/monaco-editor"],
  ["IntelliJ IDEA", "Applied Sciences & Health", 1, "remote_host", "https://www.jetbrains.com/idea", "Gitpod", "https://www.gitpod.io"],
  ["PyCharm", "Applied Sciences & Health", 1, "remote_host", "https://www.jetbrains.com/pycharm", "Replit", "https://replit.com"],
  ["Android Studio", "Applied Sciences & Health", 1, "remote_host", "https://developer.android.com/studio", "Replit", "https://replit.com"],
  ["Git/GitHub", "Applied Sciences & Health", 1, "browser_ide", "https://github.com", null, null],
  ["Python", "Applied Sciences & Health", 1, "browser_ide", "https://www.python.org", "Google Colab", "https://colab.research.google.com"],
  ["Docker", "Applied Sciences & Health", 1, "remote_host", "https://www.docker.com", "Play with Docker", "https://labs.play-with-docker.com"],
  ["SPSS", "Applied Sciences & Health", 1, "remote_host", "https://www.ibm.com/spss", "Jamovi", "https://www.jamovi.org"],
  ["Stata", "Applied Sciences & Health", 1, "remote_host", "https://www.stata.com", "JASP", "https://jasp-stats.org"],
  ["R/RStudio", "Applied Sciences & Health", 1, "browser_ide", "https://rstudio.com", "RStudio Cloud", "https://rstudio.cloud"],
  ["Burp Suite", "Applied Sciences & Health", 1, "remote_host", "https://portswigger.net/burp", "OWASP ZAP", "https://www.zaproxy.org"],
  ["Cisco Packet Tracer", "Applied Sciences & Health", 1, "remote_host", "https://www.netacad.com", "GNS3 Web", "https://www.gns3.com"],
  ["QGIS", "Applied Sciences & Health", 1, "remote_host", "https://qgis.org", "Google Earth Web", "https://earth.google.com"],
  ["GraphPad Prism", "Applied Sciences & Health", 1, "remote_host", "https://www.graphpad.com", "Jamovi", "https://www.jamovi.org"],
  ["ChemDraw", "Applied Sciences & Health", 1, "remote_host", "https://www.perkinelmer.com", "Marvin JS", "https://marvinjs.chemaxon.com"],
  ["ImageJ", "Applied Sciences & Health", 1, "browser_ide", "https://imagej.net", "ImageJ Web", "https://ij.imjoy.io"],

  // Tier 1 — Applied Arts & Hospitality
  ["Adobe Photoshop", "Applied Arts & Hospitality", 1, "remote_host", "https://www.adobe.com/products/photoshop", "Photopea", "https://www.photopea.com"],
  ["Adobe Illustrator", "Applied Arts & Hospitality", 1, "remote_host", "https://www.adobe.com/products/illustrator", "Inkscape Web", "https://inkscape.org"],
  ["Adobe InDesign", "Applied Arts & Hospitality", 1, "remote_host", "https://www.adobe.com/products/indesign", "Canva", "https://www.canva.com"],
  ["Premiere Pro", "Applied Arts & Hospitality", 1, "remote_host", "https://www.adobe.com/products/premiere", "CapCut Web", "https://www.capcut.com"],
  ["After Effects", "Applied Arts & Hospitality", 1, "remote_host", "https://www.adobe.com/products/aftereffects", "CapCut Web", "https://www.capcut.com"],
  ["CLO 3D", "Applied Arts & Hospitality", 1, "remote_host", "https://www.clo3d.com", "Marvelous Viewer", "https://www.marvelousdesigner.com"],
  ["CorelDRAW", "Applied Arts & Hospitality", 1, "remote_host", "https://www.coreldraw.com", "Inkscape", "https://inkscape.org"],
  ["Figma", "Applied Arts & Hospitality", 1, "doc_collab", "https://www.figma.com", null, null],
  ["DaVinci Resolve", "Applied Arts & Hospitality", 1, "remote_host", "https://www.blackmagicdesign.com", "CapCut Web", "https://www.capcut.com"],
  ["Blender", "Applied Arts & Hospitality", 1, "remote_host", "https://www.blender.org", "Sketchfab", "https://sketchfab.com"],
  ["FL Studio", "Applied Arts & Hospitality", 1, "remote_host", "https://www.image-line.com", "BandLab", "https://www.bandlab.com"],
  ["Opera PMS", "Applied Arts & Hospitality", 1, "remote_host", "https://www.oracle.com/hospitality", "Google Sheets Templates", "https://sheets.google.com"],

  // Tier 1 — Business & Secretaryship
  ["TallyPrime", "Business & Secretaryship", 1, "remote_host", "https://tallysolutions.com", "Akaunting", "https://akaunting.com"],
  ["QuickBooks", "Business & Secretaryship", 1, "remote_host", "https://quickbooks.intuit.com", "Wave", "https://www.waveapps.com"],
  ["Sage 50", "Business & Secretaryship", 1, "remote_host", "https://www.sage.com", "Akaunting", "https://akaunting.com"],
  ["Power BI", "Business & Secretaryship", 1, "remote_host", "https://powerbi.microsoft.com", "Looker Studio", "https://lookerstudio.google.com"],
  ["Tableau", "Business & Secretaryship", 1, "remote_host", "https://www.tableau.com", "Metabase", "https://www.metabase.com"],
  ["EViews", "Business & Secretaryship", 1, "remote_host", "https://www.eviews.com", "Gretl", "https://gretl.sourceforge.net"],
  ["SAP", "Business & Secretaryship", 1, "remote_host", "https://www.sap.com", "Odoo", "https://www.odoo.com"],
  ["Trello", "Business & Secretaryship", 1, "doc_collab", "https://trello.com", null, null],
  ["Notion", "Business & Secretaryship", 1, "doc_collab", "https://www.notion.so", null, null],
];

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demo seed is disabled in production");
  }

  // Institution → faculty → department → program chain
  const atu = await db.institution.upsert({
    where: { code: "ATU" },
    update: {},
    create: { code: "ATU", name: "Accra Technical University" },
  });

  const sci = await db.faculty.upsert({
    where: { institutionId_name: { institutionId: atu.id, name: "Applied Sciences & Health" } },
    update: {},
    create: { institutionId: atu.id, name: "Applied Sciences & Health" },
  });
  const csDept = await db.department.upsert({
    where: { facultyId_name: { facultyId: sci.id, name: "Computer Science" } },
    update: {},
    create: { facultyId: sci.id, name: "Computer Science" },
  });
  const csProgram = await db.program.upsert({
    where: { departmentId_name_level: { departmentId: csDept.id, name: "HND Computer Science", level: "300" } },
    update: {},
    create: { departmentId: csDept.id, name: "HND Computer Science", level: "300" },
  });

  for (const [name, category, tier, mode, providerUrl, fallbackName, fallbackUrl] of REGISTRY) {
    const software = await db.software.upsert({
      where: { name_category: { name, category } },
      update: { executionMode: mode, providerUrl, fallbackName, fallbackUrl },
      create: { name, category, tier, executionMode: mode, providerUrl, fallbackName, fallbackUrl },
    });
    if (category !== "Universal Core") continue;
    await db.programSoftware.upsert({
      where: { programId_softwareId: { programId: csProgram.id, softwareId: software.id } },
      update: {},
      create: { programId: csProgram.id, softwareId: software.id },
    });
  }

  // Real demo accounts (OTP codes are issued at runtime — nothing fabricated)
  const lecturer = await db.user.upsert({
    where: { studentId: "ATU/STAFF/001" },
    update: {},
    create: {
      studentId: "ATU/STAFF/001",
      phone: "+233240000010",
      name: "Dr. Adjoa Mensah",
      role: "lecturer",
      verified: true,
      institutionId: atu.id,
    },
  });
  const student = await db.user.upsert({
    where: { studentId: "ATU/CS/2024/001" },
    update: {},
    create: {
      studentId: "ATU/CS/2024/001",
      phone: "+233240000001",
      name: "Ama Kyei",
      role: "student",
      verified: true,
      institutionId: atu.id,
    },
  });

  const group = await db.group.upsert({
    where: { code: "ATU-CPS-A1B2C3" },
    update: {},
    create: {
      code: "ATU-CPS-A1B2C3",
      name: "CPS Final Year Project",
      institutionId: atu.id,
      programId: csProgram.id,
      topic: "AI-Based Attendance System",
      ownerId: student.id,
      activeHostId: student.id,
    },
  });
  await db.groupMember.upsert({
    where: { groupId_userId: { groupId: group.id, userId: student.id } },
    update: {},
    create: { groupId: group.id, userId: student.id },
  });

  await db.assignment.upsert({
    where: { id: "00000000-0000-4000-8000-000000000001" },
    update: {},
    create: {
      id: "00000000-0000-4000-8000-000000000001",
      lecturerId: lecturer.id,
      groupId: group.id,
      course: "CPS 301",
      title: "Literature Review Draft",
      brief: "Submit a 10-source literature review for the attendance system topic.",
      dueAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  console.log(`Seeded ${REGISTRY.length} real software entries + demo academics rows.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
