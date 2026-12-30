INSERT INTO institutions(code,name) VALUES ('ATU','Accra Technical University') ON CONFLICT(code) DO NOTHING;

INSERT INTO software(name,category,tier,approved) VALUES
('Microsoft Word','Universal Core',0,true),('Microsoft PowerPoint','Universal Core',0,true),
('Microsoft Excel','Universal Core',0,true),('Microsoft OneNote','Universal Core',0,true),
('Microsoft Access','Universal Core',0,true),('Microsoft Publisher','Universal Core',0,true),
('Google Docs','Universal Core',0,true),('Google Slides','Universal Core',0,true),
('Google Sheets','Universal Core',0,true),('WPS Office','Universal Core',0,true),
('LibreOffice','Universal Core',0,true),('Adobe Acrobat','Universal Core',0,true),
('Foxit PDF','Universal Core',0,true),('PDF Merger & Compressor','Universal Core',0,true),
('Microsoft Visio','Universal Core',0,true),('Draw.io','Universal Core',0,true),
('Lucidchart','Universal Core',0,true),('Canva','Universal Core',0,true),
('Miro','Universal Core',0,true),('Zotero','Universal Core',0,true),
('Mendeley','Universal Core',0,true),('Grammarly','Universal Core',0,true),
('LanguageTool','Universal Core',0,true),('Notepad++','Universal Core',0,true)
ON CONFLICT(name,category) DO NOTHING;

INSERT INTO software(name,category,tier,approved) VALUES
('AutoCAD','Engineering',1,true),('MATLAB','Engineering',1,true),
('Proteus','Engineering',1,true),('KiCad','Engineering',1,true),
('SolidWorks','Engineering',1,true),('ANSYS','Engineering',1,true),
('Revit','Built Environment',1,true),('Primavera P6','Built Environment',1,true),
('ArchiCAD','Built Environment',1,true),('SketchUp','Built Environment',1,true),
('VS Code','Applied Sciences & Health',1,true),('Python','Applied Sciences & Health',1,true),
('R/RStudio','Applied Sciences & Health',1,true),('SPSS','Applied Sciences & Health',1,true),
('QGIS','Applied Sciences & Health',1,true),('Docker','Applied Sciences & Health',1,true),
('Adobe Photoshop','Applied Arts & Hospitality',1,true),('CLO 3D','Applied Arts & Hospitality',1,true),
('Blender','Applied Arts & Hospitality',1,true),('Premiere Pro','Applied Arts & Hospitality',1,true),
('Opera PMS','Applied Arts & Hospitality',1,true),('TallyPrime','Business & Secretaryship',1,true),
('QuickBooks','Business & Secretaryship',1,true),('Power BI','Business & Secretaryship',1,true),
('SAP','Business & Secretaryship',1,true),('Trello','Business & Secretaryship',1,true)
ON CONFLICT(name,category) DO NOTHING;
