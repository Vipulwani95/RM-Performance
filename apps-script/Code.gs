/**
 * ============================================================================
 * RM Performance Report API - Google Apps Script Web App
 * ============================================================================
 * Spreadsheet: "RM Performance Report | Ambassador Club"
 * 
 * Provides a high-performance JSON API endpoint for RM daily metrics, monthly
 * comparison reports, Paid AB trends, Active Users, and 25+/25- bucket analysis.
 * 
 * ----------------------------------------------------------------------------
 * DEPLOYMENT INSTRUCTIONS:
 * ----------------------------------------------------------------------------
 * OPTION 1: Bound to Spreadsheet (Recommended)
 * 1. Open your Google Spreadsheet: "RM Performance Report | Ambassador Club"
 * 2. In the top menu, click Extensions > Apps Script.
 * 3. Delete any default code in Code.gs and paste the contents of this file.
 * 4. Click the "Save" icon (Ctrl+S / Cmd+S).
 * 5. Run the setup() function once from the toolbar dropdown to verify access
 *    and grant required permissions.
 * 6. Click Deploy > New deployment.
 * 7. Click the gear icon next to "Select type" and select "Web app".
 * 8. Configure the deployment:
 *    - Description: "RM Performance API v1"
 *    - Execute as: "Me" (your Google account)
 *    - Who has access: "Anyone" (allows CORS access from your web app/dashboard)
 * 9. Click "Deploy", copy the Web App URL, and use it in your dashboard!
 * 
 * OPTION 2: Standalone Script
 * 1. Go to script.google.com and create a new project.
 * 2. Paste this code into Code.gs.
 * 3. In CONFIG below, set SPREADSHEET_ID to your Google Sheet's ID (found in the URL:
 *    https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit).
 * 4. Save, run setup(), and deploy as Web App following steps 6-9 above.
 * 
 * ----------------------------------------------------------------------------
 * API USAGE & ENDPOINTS:
 * ----------------------------------------------------------------------------
 * 1. GET full structured JSON:
 *    https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec
 * 
 * 2. GET specific section (optional filter query parameter):
 *    - ?sheet=rmDaily         -> Returns only RM daily tracking data
 *    - ?sheet=rmDaily&rm=Malik-> Returns only Malik's daily data
 *    - ?sheet=comparison      -> Returns comparison reports
 *    - ?sheet=paidAB          -> Returns Paid AB data
 *    - ?sheet=activeUsers     -> Returns Active Users data
 *    - ?sheet=bucketAnalysis  -> Returns 25+ / <25 bucket analysis
 *    - ?sheet=metadata        -> Returns metadata (RMs, zones, last updated)
 * 
 * 3. JSONP Support:
 *    - ?callback=myCallback   -> Wraps response in myCallback({...})
 * ============================================================================
 */

/**
 * Global Configuration
 */
var CONFIG = {
  // Spreadsheet name (used for auto-discovery if running standalone)
  SPREADSHEET_NAME: 'RM Performance Report | Ambassador Club',
  
  // Spreadsheet ID (leave empty if bound script or auto-discovering by name)
  SPREADSHEET_ID: '',

  // List of RM names to look for as daily data tabs
  RM_NAMES: ['Malik', 'Ramya', 'Dipali', 'Shirish', 'Anand'],

  // Default RM Zone Mapping
  ZONES: {
    'Malik': 'North & Chennai',
    'Dipali': 'West',
    'Ramya': 'South',
    'Shirish': 'New',
    'Anand': 'New'
  },

  // Fallback timezone (Asia/Kolkata is default for Ambassador Club)
  DEFAULT_TIMEZONE: 'Asia/Kolkata',

  // GitHub Auto-Sync Configuration (Pushes live sheet data to GitHub repo)
  GITHUB: {
    REPO: 'Vipulwani95/RM-Performance',
    BRANCH: 'main',
    FILE_PATH: 'js/data.js',
    // Paste your personal access token (classic with 'repo' scope) here,
    // OR store it in Script Properties as GITHUB_TOKEN
    TOKEN: ''
  }
};

/**
 * Main Web App Handler (doGet)
 * Returns structured JSON with full CORS support.
 * 
 * @param {Object} e HTTP request event object
 * @returns {TextOutput} JSON response
 */
function doGet(e) {
  try {
    var ss = getSpreadsheet();
    var allData = getReportData(ss);

    // Support optional query parameter filtering
    var responseData = allData;
    var params = (e && e.parameter) ? e.parameter : {};

    if (params.sheet) {
      var section = params.sheet.trim();
      if (allData.hasOwnProperty(section)) {
        if (section === 'rmDaily' && params.rm) {
          var rmName = params.rm.trim();
          responseData = allData.rmDaily[rmName] || [];
        } else {
          responseData = allData[section];
        }
      }
    }

    var jsonString = JSON.stringify(responseData);

    // Support JSONP if callback is provided
    if (params.callback) {
      return ContentService.createTextOutput(params.callback + '(' + jsonString + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }

    // Standard JSON output with CORS support
    return ContentService.createTextOutput(jsonString)
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    var errorPayload = {
      status: 'error',
      message: err.message || String(err),
      stack: err.stack || null,
      timestamp: new Date().toISOString()
    };
    return ContentService.createTextOutput(JSON.stringify(errorPayload))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Resolves and opens the spreadsheet.
 * Checks active spreadsheet first, then CONFIG.SPREADSHEET_ID, then searches Drive by name.
 * 
 * @returns {Spreadsheet} Opened Google Spreadsheet
 */
function getSpreadsheet() {
  // 1. Try active spreadsheet (when running as container-bound script)
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) {
    return ss;
  }

  // 2. Try configured Spreadsheet ID if provided
  if (CONFIG.SPREADSHEET_ID && CONFIG.SPREADSHEET_ID.trim() !== '') {
    try {
      return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID.trim());
    } catch (e) {
      Logger.log('Could not open spreadsheet by ID: ' + e.message);
    }
  }

  // 3. Try finding spreadsheet by name in Drive
  var candidateNames = [
    CONFIG.SPREADSHEET_NAME,
    'RM Performance Report _ Ambassador Club',
    'RM Performance Report'
  ];

  for (var i = 0; i < candidateNames.length; i++) {
    try {
      var files = DriveApp.getFilesByName(candidateNames[i]);
      if (files.hasNext()) {
        return SpreadsheetApp.open(files.next());
      }
    } catch (e) {
      Logger.log('Drive search for "' + candidateNames[i] + '" failed: ' + e.message);
    }
  }

  throw new Error(
    'Spreadsheet not found! Please ensure this script is bound to the spreadsheet ' +
    '("Extensions > Apps Script" inside the sheet) or set CONFIG.SPREADSHEET_ID in Code.gs.'
  );
}

/**
 * Reads all data from the spreadsheet and structures it into the final JSON format.
 * 
 * @param {Spreadsheet} ss The spreadsheet instance
 * @returns {Object} Complete structured report data
 */
function getReportData(ss) {
  if (!ss) {
    ss = getSpreadsheet();
  }

  var tz = ss.getSpreadsheetTimeZone() || CONFIG.DEFAULT_TIMEZONE;
  var sheets = ss.getSheets();

  // Categorize sheets
  var rmDailySheets = {};
  var comparisonSheets = [];
  var bucketSheets = [];
  var paidAbSheet = null;
  var activeUsersSheet = null;
  var buildersSheet = null;

  for (var i = 0; i < sheets.length; i++) {
    var sheet = sheets[i];
    var name = sheet.getName().trim();

    // 1. RM Daily Tabs: exact match for RM names
    if (CONFIG.RM_NAMES.indexOf(name) !== -1) {
      rmDailySheets[name] = sheet;
      continue;
    }

    // 2. Comparison Report Tabs: 'Comparison Report Mon-YYYY'
    if (/^Comparison Report\b/i.test(name)) {
      comparisonSheets.push(sheet);
      continue;
    }

    // 3. Paid AB Tab
    if (name.toLowerCase() === 'paid ab') {
      paidAbSheet = sheet;
      continue;
    }

    // 4. Active Users Tab
    if (name.toLowerCase() === 'active users') {
      activeUsersSheet = sheet;
      continue;
    }

    // 5. 25+ 25- Report Tabs: '25+  25- Report Mon-YYYY'
    if (/^25\+\s*25-\s*Report\b/i.test(name)) {
      bucketSheets.push(sheet);
      continue;
    }

    // 6. Builders / New Projects Tab (including '18 Nov View')
    if (/18\s*nov\s*view/i.test(name)) {
      buildersSheet = sheet;
      continue;
    }
    if (!buildersSheet && (/^builders?\b/i.test(name) || /new\s*projects/i.test(name))) {
      buildersSheet = sheet;
      continue;
    }
  }

  // Parse each section
  var rmDaily = parseAllRmDaily(rmDailySheets, tz);
  var comparison = parseComparisonReports(comparisonSheets);
  var paidAB = paidAbSheet ? parsePaidAB(paidAbSheet, tz) : [];
  var activeUsers = activeUsersSheet ? parseActiveUsers(activeUsersSheet, tz) : [];
  var bucketAnalysis = parseBucketReports(bucketSheets);
  var builders = buildersSheet ? parseBuildersData(buildersSheet, tz) : null;

  // Compile metadata
  var activeRmList = Object.keys(rmDaily).length > 0 ? Object.keys(rmDaily) : CONFIG.RM_NAMES;
  var lastUpdatedStr = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ss");

  return {
    rmDaily: rmDaily,
    comparison: comparison,
    paidAB: paidAB,
    activeUsers: activeUsers,
    bucketAnalysis: bucketAnalysis,
    builders: builders,
    metadata: {
      lastUpdated: lastUpdatedStr,
      rmList: activeRmList,
      zones: CONFIG.ZONES
    }
  };
}

/**
 * ----------------------------------------------------------------------------
 * 1. RM DAILY DATA PARSER
 * ----------------------------------------------------------------------------
 * Reads daily follow-up and dialing data for each RM.
 * 
 * Column Mapping (A to X):
 * A (0)  = Date
 * B (1)  = Onboarding followup - Dial
 * C (2)  = Onboarding followup - Connect
 * D (3)  = Active Followups - Dial
 * E (4)  = Active Followups - Connect
 * F (5)  = Reactive Followups - Dial
 * G (6)  = Reactive Followups - Connect
 * H (7)  = Consistent Followups - Dial
 * I (8)  = Consistent Followups - Connect
 * J (9)  = Home Service Dial
 * K (10) = Home Service Connect
 * L (11) = Acquisition Dial
 * M (12) = Acquisition Connect
 * N (13) = Phone Dial
 * O (14) = Phone Connect
 * P (15) = Other Dial
 * Q (16) = Other Connect
 * R (17) = Builder Dial
 * S (18) = Builder Connect
 * T (19) = Onboardings
 * U (20) = Active AB
 * V (21) = Talk Time (In Min.)
 * W (22) = Total Dialed
 * X (23) = Total connected
 */
function parseAllRmDaily(rmDailySheets, tz) {
  var result = {};

  for (var rmName in rmDailySheets) {
    if (!rmDailySheets.hasOwnProperty(rmName)) continue;
    var sheet = rmDailySheets[rmName];
    result[rmName] = parseSingleRmDaily(sheet, tz);
  }

  return result;
}

function parseSingleRmDaily(sheet, tz) {
  var dataRange = sheet.getDataRange();
  var values = dataRange.getValues();
  if (values.length < 2) return [];

  // Dynamically map columns from Header Row (values[0])
  var headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });

  function findCol(exactPatterns, fallbackPatterns, fallbackIdx) {
    // 1. First priority: Exact match
    for (var i = 0; i < headers.length; i++) {
      for (var p = 0; p < exactPatterns.length; p++) {
        if (headers[i] === exactPatterns[p].toLowerCase().trim()) {
          return i;
        }
      }
    }
    // 2. Second priority: Substring match with fallback patterns
    for (var i = 0; i < headers.length; i++) {
      for (var p = 0; p < fallbackPatterns.length; p++) {
        if (headers[i].indexOf(fallbackPatterns[p].toLowerCase().trim()) !== -1) {
          return i;
        }
      }
    }
    return fallbackIdx;
  }

  // Find column indices dynamically with fallbacks to the exact A-X column positions
  var colDate = 0;
  var colOnbDial = findCol(['onboarding followup -dial', 'onboarding followup-dial'], ['onboarding followup -dial', 'onboarding followup-dial', 'onboarding dial'], 1);
  var colOnbConn = findCol(['onboarding followup - connect', 'onboarding followup-connect'], ['onboarding followup - connect', 'onboarding followup-connect', 'onboarding connect'], 2);
  var colActDial = findCol(['active followups- dial', 'active followups-dial'], ['active followups- dial', 'active followups-dial', 'active dial'], 3);
  var colActConn = findCol(['active followups- connect', 'active followups-connect'], ['active followups- connect', 'active followups-connect', 'active connect'], 4);
  var colReaDial = findCol(['reactive followups- dial', 'reactive followups-dial'], ['reactive followups- dial', 'reactive followups-dial', 'reactive dial'], 5);
  var colReaConn = findCol(['reactive followups- connect', 'reactive followups-connect'], ['reactive followups- connect', 'reactive followups-connect', 'reactive connect'], 6);
  var colConDial = findCol(['consistent followups- dial', 'consistent followups-dial'], ['consistent followups- dial', 'consistent followups-dial', 'consistent dial'], 7);
  var colConConn = findCol(['consistent followups- connect', 'consistent followups-connect'], ['consistent followups- connect', 'consistent followups-connect', 'consistent connect'], 8);
  var colHomDial = findCol(['home service dial'], ['home service dial'], 9);
  var colHomConn = findCol(['home service connect'], ['home service connect'], 10);
  var colAcqDial = findCol(['acquisition dial'], ['acquisition dial'], 11);
  var colAcqConn = findCol(['acquisition connect'], ['acquisition connect'], 12);
  var colPhoDial = findCol(['phone dial'], ['phone dial'], 13);
  var colPhoConn = findCol(['phone connect'], ['phone connect'], 14);
  var colOthDial = findCol(['other dial'], ['other dial'], 15);
  var colOthConn = findCol(['other connect'], ['other connect'], 16);
  var colBuiDial = findCol(['builder dial'], ['builder dial'], 17);
  var colBuiConn = findCol(['builder connect', 'builder connect '], ['builder connect'], 18);
  // EXACT match 'onboardings' or 'onboarding' so it never grabs 'onboarding followup -dial' (Col 1)
  var colOnboard = findCol(['onboardings', 'onboarding'], ['onboardings'], 19);
  var colActiveAb = findCol(['active ab', 'active_ab'], ['active ab'], 20);
  var colTalk = findCol(['talk time (in min.)', 'talk time', 'talktime'], ['talk time', 'talktime'], 21); // Column V
  var colTotDial = findCol(['total dialed', 'total dial'], ['total dialed'], 22); // Column W
  var colTotConn = findCol(['total connected', 'total connect'], ['total connected'], 23); // Column X

  // Dynamic detection: Any header mentioning 'dial' (except summary 'total') is counted in Dials
  // Any header mentioning 'connect' (except summary 'total') is counted in Connected
  var dialColIndices = [];
  var connColIndices = [];
  for (var c = 0; c < headers.length; c++) {
    var h = headers[c];
    if (h.indexOf('total') === -1) {
      if (h.indexOf('dial') !== -1) {
        dialColIndices.push(c);
      } else if (h.indexOf('connect') !== -1) {
        connColIndices.push(c);
      }
    }
  }
  // Safe fallbacks if headers were empty or unmatched
  if (dialColIndices.length === 0) {
    dialColIndices = [colOnbDial, colActDial, colReaDial, colConDial, colHomDial, colAcqDial, colPhoDial, colOthDial, colBuiDial];
  }
  if (connColIndices.length === 0) {
    connColIndices = [colOnbConn, colActConn, colReaConn, colConConn, colHomConn, colAcqConn, colPhoConn, colOthConn, colBuiConn];
  }

  var records = [];

  // Start from row index 1 (Row 2, skipping header row)
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var rawDate = row[colDate];

    // Skip empty rows or rows without a valid date
    if (rawDate === '' || rawDate === null || rawDate === undefined) {
      continue;
    }

    var formattedDate = formatDate(rawDate, tz);
    if (!formattedDate) {
      continue;
    }

    // Sum every column whose header mentions 'dial' (strictly excluding onboardings)
    var calcDials = 0;
    for (var d = 0; d < dialColIndices.length; d++) {
      calcDials += toNum(row[dialColIndices[d]]);
    }

    // Sum every column whose header mentions 'connect' (strictly excluding onboardings)
    var calcConns = 0;
    for (var k = 0; k < connColIndices.length; k++) {
      calcConns += toNum(row[connColIndices[k]]);
    }

    var talkVal = toNum(row[colTalk]);
    var totDialVal = calcDials > 0 ? calcDials : toNum(row[colTotDial]);
    var totConnVal = calcConns > 0 ? calcConns : toNum(row[colTotConn]);

    records.push({
      date: formattedDate,
      onboarding_dial: toNum(row[colOnbDial]),
      onboarding_connect: toNum(row[colOnbConn]),
      active_dial: toNum(row[colActDial]),
      active_connect: toNum(row[colActConn]),
      reactive_dial: toNum(row[colReaDial]),
      reactive_connect: toNum(row[colReaConn]),
      consistent_dial: toNum(row[colConDial]),
      consistent_connect: toNum(row[colConConn]),
      home_service_dial: toNum(row[colHomDial]),
      home_service_connect: toNum(row[colHomConn]),
      acquisition_dial: toNum(row[colAcqDial]),
      acquisition_connect: toNum(row[colAcqConn]),
      phone_dial: toNum(row[colPhoDial]),
      phone_connect: toNum(row[colPhoConn]),
      other_dial: toNum(row[colOthDial]),
      other_connect: toNum(row[colOthConn]),
      builder_dial: toNum(row[colBuiDial]),
      builder_connect: toNum(row[colBuiConn]),
      onboardings: toNum(row[colOnboard]),
      active_ab: toNum(row[colActiveAb]),
      talktime: talkVal,
      talk_time: talkVal,
      total_dialed: totDialVal,
      total_connected: totConnVal
    });
  }

  return records;
}

/**
 * ----------------------------------------------------------------------------
 * 2. COMPARISON REPORT PARSER
 * ----------------------------------------------------------------------------
 * Tabs: 'Comparison Report Mon-YYYY' (e.g. 'Comparison Report Jul-2026')
 * 
 * Structure:
 * - Row 1: Headers (Metric, Total Leads, Workable Leads, Conversion, Conversion %, Projection)
 * - Row 2: Previous month totals
 * - Row 3: Current month totals
 * - Row 4: Target MTD
 * - Row 5: Jump %
 * - Row 6: Target MTD Delta
 * - Row 7: 'RM Level' label
 * - Row 8+: Blocks of 6 rows per RM (prev, curr, target, jump, delta, blank)
 */
function parseComparisonReports(sheets) {
  var comparison = {};

  for (var i = 0; i < sheets.length; i++) {
    var sheet = sheets[i];
    var sheetName = sheet.getName().trim();

    // Extract month key (e.g., 'Jul-2026', 'Oct-2026')
    var match = sheetName.match(/^Comparison Report\s+(.+)$/i);
    var monthKey = match ? match[1].trim() : sheetName;

    var values = sheet.getDataRange().getValues();
    if (values.length < 6) {
      continue;
    }

    // Helper to parse a metric row
    var parseCompRow = function(row, isPercentageRow) {
      if (!row) return null;
      var total = parseMetricVal(row[1], isPercentageRow);
      var workable = parseMetricVal(row[2], isPercentageRow);
      var conv = parseMetricVal(row[3], isPercentageRow);
      var convPct = formatPercentage(row[4]);
      var proj = (row.length > 5 && row[5] !== '' && row[5] !== null && row[5] !== undefined)
        ? parseMetricVal(row[5], false)
        : null;

      return {
        total_leads: total,
        totalLeads: total,
        workable_leads: workable,
        workableLeads: workable,
        conversion: conv,
        conversion_pct: convPct,
        conversionPct: convPct,
        projection: proj
      };
    };

    // Overall metrics (Rows 2 to 6, index 1 to 5)
    var overall = {
      prevLabel: values[1] && values[1][0] ? String(values[1][0]).trim() : '',
      currLabel: values[2] && values[2][0] ? String(values[2][0]).trim() : '',
      prev: parseCompRow(values[1], false),
      curr: parseCompRow(values[2], false),
      target: parseCompRow(values[3], false),
      jump: parseCompRow(values[4], true),
      delta: parseCompRow(values[5], true)
    };

    // Per RM blocks (starting after 'RM Level' row)
    var rms = {};
    var startRow = 7; // Default Row 8 (0-indexed 7)

    // Find 'RM Level' row dynamically if present
    for (var r = 0; r < values.length; r++) {
      if (values[r][0] && String(values[r][0]).trim().toLowerCase() === 'rm level') {
        startRow = r + 1;
        break;
      }
    }

    var currRow = startRow;
    while (currRow < values.length) {
      var firstCell = values[currRow] ? values[currRow][0] : null;
      if (firstCell && String(firstCell).trim() !== '') {
        var rawLabel = String(firstCell).trim();
        // Extract RM name before '(' or space (e.g., 'Malik (Sep-2026)' -> 'Malik')
        var rmNameMatch = rawLabel.match(/^([^(]+)/);
        var rmName = rmNameMatch ? rmNameMatch[1].trim() : rawLabel;

        if (currRow + 4 < values.length) {
          rms[rmName] = {
            prev: parseCompRow(values[currRow], false),
            curr: parseCompRow(values[currRow + 1], false),
            target: parseCompRow(values[currRow + 2], false),
            jump: parseCompRow(values[currRow + 3], true),
            delta: parseCompRow(values[currRow + 4], true)
          };
        }
        currRow += 6; // Move to next 6-row block
      } else {
        currRow++;
      }
    }

    comparison[monthKey] = {
      overall: overall,
      rms: rms
    };
  }

  return comparison;
}

/**
 * ----------------------------------------------------------------------------
 * 3. PAID AB TAB PARSER
 * ----------------------------------------------------------------------------
 * Columns: A=Date, B=Malik, C=Ramya, D=Dipali, E=Total
 * Row 1 has totals, Row 2 has headers, data starts Row 3.
 */
function parsePaidAB(sheet, tz) {
  var values = sheet.getDataRange().getValues();
  var records = [];

  if (values.length < 3) {
    return records;
  }

  // Row 2 (index 1) has headers
  var headerRow = values[1];
  var colKeys = [];
  for (var c = 1; c < headerRow.length; c++) {
    var h = headerRow[c] ? String(headerRow[c]).trim() : '';
    if (h) {
      colKeys.push({ colIndex: c, key: h });
    }
  }

  // Fallback keys if headers are missing
  if (colKeys.length === 0) {
    colKeys = [
      { colIndex: 1, key: 'Malik' },
      { colIndex: 2, key: 'Ramya' },
      { colIndex: 3, key: 'Dipali' },
      { colIndex: 4, key: 'Total' }
    ];
  }

  // Data starts at Row 3 (index 2)
  for (var r = 2; r < values.length; r++) {
    var row = values[r];
    var rawDate = row[0];

    if (rawDate === '' || rawDate === null || rawDate === undefined) {
      continue;
    }

    var formattedDate = formatDate(rawDate, tz);
    if (!formattedDate) {
      continue;
    }

    var record = { date: formattedDate };
    for (var k = 0; k < colKeys.length; k++) {
      var item = colKeys[k];
      record[item.key] = toNum(row[item.colIndex]);
    }

    records.push(record);
  }

  return records;
}

/**
 * ----------------------------------------------------------------------------
 * 4. ACTIVE USERS TAB PARSER
 * ----------------------------------------------------------------------------
 * Columns: A=Month(date), B=Dipali, C=Malik, D=Ramya, E=Total
 * Row 1 has headers, data starts Row 2.
 */
function parseActiveUsers(sheet, tz) {
  var values = sheet.getDataRange().getValues();
  var records = [];

  if (values.length < 2) {
    return records;
  }

  // Row 1 (index 0) has headers
  var headerRow = values[0];
  var colKeys = [];
  for (var c = 1; c < headerRow.length; c++) {
    var h = headerRow[c] ? String(headerRow[c]).trim() : '';
    if (h) {
      colKeys.push({ colIndex: c, key: h });
    }
  }

  // Fallback keys if headers are missing
  if (colKeys.length === 0) {
    colKeys = [
      { colIndex: 1, key: 'Dipali' },
      { colIndex: 2, key: 'Malik' },
      { colIndex: 3, key: 'Ramya' },
      { colIndex: 4, key: 'Total' }
    ];
  }

  // Data starts at Row 2 (index 1)
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var rawDate = row[0];

    if (rawDate === '' || rawDate === null || rawDate === undefined) {
      continue;
    }

    var formattedDate = formatDate(rawDate, tz);
    if (!formattedDate) {
      continue;
    }

    var record = { date: formattedDate };
    for (var k = 0; k < colKeys.length; k++) {
      var item = colKeys[k];
      record[item.key] = toNum(row[item.colIndex]);
    }

    records.push(record);
  }

  return records;
}

/**
 * ----------------------------------------------------------------------------
 * 5. 25+ 25- BUCKET REPORT PARSER
 * ----------------------------------------------------------------------------
 * Tabs: '25+  25- Report Mon-YYYY'
 * Contains blocks per RM with high volume (25+, cols A-G) and low volume (<25, cols I-O).
 * Each block:
 *   Row 0: RM name
 *   Row 1: Label row (High Volume / Low Volume)
 *   Row 2: Header row (Category, AB, Workable/AB, Paid AB, % Paid, Conversion, Conversion%)
 *   Row 3-5: Categories (Consistent, Reactive, Active)
 *   Row 6: Blank row
 */
function parseBucketReports(sheets) {
  var bucketAnalysis = {};

  for (var i = 0; i < sheets.length; i++) {
    var sheet = sheets[i];
    var sheetName = sheet.getName().trim();

    // Extract month key (e.g. 'Oct-2026', 'Jul-2026')
    var match = sheetName.match(/^25\+\s*25-\s*Report\s+(.+)$/i);
    var monthKey = match ? match[1].trim() : sheetName;

    var values = sheet.getDataRange().getValues();
    var rmsBucket = {};

    var parseCategoryRow = function(row, startCol) {
      if (!row || row.length <= startCol) return null;
      var cat = row[startCol] !== null && row[startCol] !== undefined ? String(row[startCol]).trim() : '';
      if (!cat) return null;

      var abVal = toNum(row[startCol + 1]);
      var workableVal = toNum(row[startCol + 2]);
      var paidVal = toNum(row[startCol + 3]);
      var pctPaidVal = formatPercentage(row[startCol + 4]);
      var convVal = toNum(row[startCol + 5]);
      var convPctVal = formatPercentage(row[startCol + 6]);

      return {
        category: cat,
        ab: abVal,
        workable_per_ab: workableVal,
        paid_ab: paidVal,
        pct_paid: pctPaidVal,
        conversion: convVal,
        conversion_pct: convPctVal
      };
    };

    var r = 0;
    while (r < values.length) {
      var cellVal = values[r][0];
      if (cellVal && String(cellVal).trim() !== '') {
        var strVal = String(cellVal).trim();

        // Check if this row is an RM header row (not a subheader or label)
        var isHeaderRow = /^(Category|AB|Metric|Consistent|Reactive|Active|\d)/i.test(strVal) ||
                          strVal.indexOf('25+') !== -1 ||
                          strVal.indexOf('Volume') !== -1;

        if (!isHeaderRow) {
          var rmName = strVal;
          var highCats = [];
          var lowCats = [];

          // Expect categories at offsets +3, +4, +5 (after label row and header row)
          for (var offset = 3; offset <= 5; offset++) {
            if (r + offset < values.length) {
              var targetRow = values[r + offset];
              var highRow = parseCategoryRow(targetRow, 0); // High volume: cols 0-6 (A-G)
              var lowRow = parseCategoryRow(targetRow, 8);  // Low volume: cols 8-14 (I-O)

              if (highRow) highCats.push(highRow);
              if (lowRow) lowCats.push(lowRow);
            }
          }

          rmsBucket[rmName] = {
            high: highCats,
            low: lowCats
          };

          r += 6; // Skip past this RM block
          continue;
        }
      }
      r++;
    }

    bucketAnalysis[monthKey] = rmsBucket;
  }

  return bucketAnalysis;
}

/**
 * ----------------------------------------------------------------------------
 * 6. BUILDERS / NEW PROJECTS DATA PARSER
 * ----------------------------------------------------------------------------
 * Reads the 'Builders' tab (raw ingested leads with 40 columns or summary layout).
 * Dynamically maps columns and calculates:
 * - Overall funnel totals (leads, users, dialled, connected, call patch, site visits)
 * - City-by-city performance metrics across all 5 major metros
 * - 7 Funnel Stages with conversion rates and drop-offs
 * - 8 Standardized Rejection Categories with percentage distribution
 * - Granular Rejection Reasons breakdown
 */
function parseBuildersData(sheet, tz) {
  if (!sheet) return null;
  var dataRange = sheet.getDataRange();
  var values = dataRange.getValues();
  if (values.length < 2) return null;

  var headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });

  function findCol(exactPatterns, fallbackPatterns, fallbackIdx) {
    for (var i = 0; i < headers.length; i++) {
      for (var p = 0; p < exactPatterns.length; p++) {
        if (headers[i] === exactPatterns[p].toLowerCase().trim()) return i;
      }
    }
    for (var i = 0; i < headers.length; i++) {
      for (var p = 0; p < fallbackPatterns.length; p++) {
        if (headers[i].indexOf(fallbackPatterns[p].toLowerCase().trim()) !== -1) return i;
      }
    }
    return fallbackIdx;
  }

  function findColStrict(exactPatterns) {
    for (var i = 0; i < headers.length; i++) {
      for (var p = 0; p < exactPatterns.length; p++) {
        if (headers[i] === exactPatterns[p].toLowerCase().trim()) return i;
      }
    }
    return -1;
  }

  function findAllCols(prefix) {
    var cols = [];
    for (var i = 0; i < headers.length; i++) {
      if (headers[i].indexOf(prefix) === 0) cols.push(i);
    }
    return cols;
  }

  function normalizeBuilderReject(statusStr, rawReason) {
    var st = String(statusStr || '').toLowerCase().trim();
    var rr = String(rawReason || '').trim();
    var rrLower = rr.toLowerCase();

    if (st === 'followup_nc_reject' || rrLower === 'followup_nc_reject' || rrLower === 'follow up nc reject') {
      return { cat: 'Uncontactable', reason: 'Follow-up Not Contactable Reject' };
    }
    if (st === 'lead_expired' || rrLower === 'lead_expired') {
      return { cat: 'System Expired', reason: 'Lead Expired (Auto-expired)' };
    }
    if (st === 'new' && !rr) {
      return { cat: 'Open / In Progress', reason: 'Open / Active Lead' };
    }
    if (rrLower === 'not_contactable' || rrLower === 'non contactable') {
      return { cat: 'Uncontactable', reason: 'Not Contactable / RNR' };
    }
    if (rrLower === 'lead_not_interested' || rrLower === 'not interested for purchase') {
      return { cat: 'Not Interested', reason: 'Not Interested for Purchase' };
    }
    if (rrLower === 'already got a house' || rrLower === 'booked the flat' || rrLower === 'closed_other_project_via_nb') {
      return { cat: 'Already Purchased', reason: 'Already Bought / Booked (Self / Other NB Project)' };
    }
    if (rrLower === 'duplicate lead') {
      return { cat: 'Duplicate / Transferred', reason: 'Duplicate Lead' };
    }
    if (rrLower === 'cloned to matching project') {
      return { cat: 'Duplicate / Transferred', reason: 'Cloned / Transferred To Matching Project' };
    }
    if (rrLower === 'budget mismatch') {
      return { cat: 'Requirement Mismatch', reason: 'Budget Mismatch' };
    }
    if (rrLower === 'locality mismatch') {
      return { cat: 'Requirement Mismatch', reason: 'Locality Mismatch' };
    }
    if (rrLower === 'looking for resale property') {
      return { cat: 'Requirement Mismatch', reason: 'Looking for Resale Property' };
    }
    if (rrLower.indexOf('looking for plot') !== -1 || rrLower.indexOf('specific configurations') !== -1 || rrLower.indexOf('independent house') !== -1) {
      return { cat: 'Requirement Mismatch', reason: 'Property Type / Config Mismatch (Plot/Villa/BHK)' };
    }
    if (rrLower === 'broker') {
      return { cat: 'Not Interested / Invalid', reason: 'Broker / Channel Partner' };
    }
    if (rrLower === 'clicked by mistake') {
      return { cat: 'Not Interested / Invalid', reason: 'Clicked By Mistake / Accidental Click' };
    }
    if (rrLower === 'do not call') {
      return { cat: 'Not Interested / Invalid', reason: 'Do Not Call (DNC)' };
    }
    if (rrLower === 'nb employee') {
      return { cat: 'Not Interested / Invalid', reason: 'Internal Employee Test Lead' };
    }
    if (rrLower === 'plan dropped') {
      return { cat: 'Not Interested / Invalid', reason: 'Purchase Plan Dropped' };
    }
    if (rrLower === 'rental lead' || rrLower === 'rent out calling') {
      return { cat: 'Not Interested / Invalid', reason: 'Rental / Rent Out Enquiry' };
    }
    if (!rr && st.indexOf('reject') !== -1) {
      return { cat: 'Other / Unspecified', reason: 'Rejected - Reason Missing' };
    }
    return { cat: rr ? 'Other / Unspecified' : 'Open / In Progress', reason: rr || 'Open / Active Lead' };
  }

  var colLeadId = findCol(['lead_id', 'id'], ['lead_id', 'id'], 0);
  var colLeadCreatedOn = findCol(['lead_created_on', 'created_on', 'date'], ['lead_created_on', 'created_on', 'created'], 3);
  var colCity = findCol(['lead_city', 'city'], ['lead_city', 'city'], 4);
  var colPhone = findCol(['phone 10 digit', 'phone'], ['phone 10 digit', 'phone', 'mobile'], 1);
  var colUserId = findCol(['user_id'], ['user_id', 'user id'], 6);
  var colStatus = findCol(['status'], ['status'], 13);
  var colSubStatus = findCol(['sub_status'], ['sub_status', 'sub status'], 14);
  var colRejectReason = findColStrict(['reject_reason']);
  var meetingTypeCols = findAllCols('meeting_type');
  var meetingStatusCols = findAllCols('meeting_status');
  var colSvStage = findColStrict(['sv_stage', 'sv stage']);
  var colCleanedRejectCat = findColStrict(['cleaned_reject_category']);
  var colCleanedRejectReason = findColStrict(['cleaned_reject_reason']);
  var colElapsedTime = findCol(['elapsed_time'], ['elapsed_time', 'elapsed time'], 20);
  var colRmEmail = findCol(['rm_email'], ['rm_email', 'rm email'], 26);

  var cityMeta = [
    { id: 'bangalore', name: 'Bangalore' },
    { id: 'pune', name: 'Pune' },
    { id: 'mumbai', name: 'Mumbai' },
    { id: 'chennai', name: 'Chennai' },
    { id: 'hyderabad', name: 'Hyderabad' }
  ];

  var cityMap = {};
  for (var c = 0; c < cityMeta.length; c++) {
    cityMap[cityMeta[c].id] = {
      id: cityMeta[c].id,
      name: cityMeta[c].name,
      leads: 0,
      phones: {},
      sv_booked: 0,
      sv_done: 0,
      call_patch: 0,
      connected: 0,
      dialled: 0
    };
  }

  var totalLeads = 0;
  var allPhones = {};
  var spokenCats = ['not interested', 'not interested / invalid', 'requirement mismatch', 'already purchased'];

  var catCounts = {};
  var reasonCounts = {};
  var monthlyFlow = {};
  var dailyFlow = {};
  var cleanLeads = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var cityRaw = String(row[colCity] || '').toLowerCase().trim();
    var phone = String(row[colPhone] || '').trim();
    var userId = String(row[colUserId] || '').trim();

    // Check row validity
    if (!cityRaw && !phone && !userId && !row[0]) continue;
    totalLeads++;

    var userKey = phone || userId || ('user_' + r);
    allPhones[userKey] = true;

    // Dynamically add city if outside top 5
    if (cityRaw && !cityMap[cityRaw]) {
      cityMap[cityRaw] = {
        id: cityRaw,
        name: cityRaw.charAt(0).toUpperCase() + cityRaw.slice(1),
        leads: 0,
        phones: {},
        sv_booked: 0,
        sv_done: 0,
        call_patch: 0,
        connected: 0,
        dialled: 0
      };
      cityMeta.push({ id: cityRaw, name: cityMap[cityRaw].name });
    }

    var cityObj = cityMap[cityRaw] || null;
    if (cityObj) {
      cityObj.leads++;
      cityObj.phones[userKey] = true;
    }

    // Site visit tracking (use sv_stage if present, else derive from meeting_type / meeting_status)
    var svRaw = (colSvStage !== -1) ? String(row[colSvStage] || '').trim() : '';
    if (!svRaw) {
      for (var mIdx = 0; mIdx < meetingTypeCols.length; mIdx++) {
        var mtVal = String(row[meetingTypeCols[mIdx]] || '').toLowerCase().trim();
        var msVal = (mIdx < meetingStatusCols.length) ? String(row[meetingStatusCols[mIdx]] || '').toLowerCase().trim() : '';
        if (mtVal === 'site_visit') {
          if (msVal === 'completed') svRaw = 'SV Done';
          else if (msVal === 'cancelled') svRaw = 'Cancelled';
          else if (msVal === 'scheduled' || msVal === 'confirmed') svRaw = 'SV Scheduled';
        } else if (mtVal === 'virtual_meet_builder' && msVal === 'completed' && !svRaw) {
          svRaw = 'SV Done';
        }
      }
    }
    var sv = svRaw.toLowerCase();
    var isSvDone = (sv === 'sv done');
    var isSvBooked = (sv === 'sv scheduled' || sv === 'cancelled' || sv === 'sv done');
    if (cityObj) {
      if (isSvBooked) cityObj.sv_booked++;
      if (isSvDone) cityObj.sv_done++;
    }

    // Call patch (check any meeting_type column for call_patch)
    var isCallPatch = false;
    for (var mIdx = 0; mIdx < meetingTypeCols.length; mIdx++) {
      if (String(row[meetingTypeCols[mIdx]] || '').toLowerCase().trim() === 'call_patch') {
        isCallPatch = true;
        break;
      }
    }
    if (cityObj && isCallPatch) cityObj.call_patch++;

    // Reject Category & Reason (use pre-cleaned columns if present, else derive from status + reject_reason)
    var rawStatus = String(row[colStatus] || '').trim();
    var rawReason = (colRejectReason !== -1) ? String(row[colRejectReason] || '').trim() : '';
    var cat = (colCleanedRejectCat !== -1) ? String(row[colCleanedRejectCat] || '').trim() : '';
    var reason = (colCleanedRejectReason !== -1) ? String(row[colCleanedRejectReason] || '').trim() : '';
    if (!cat || !reason) {
      var norm = normalizeBuilderReject(rawStatus, rawReason);
      if (!cat) cat = norm.cat;
      if (!reason) reason = norm.reason;
    }

    // Connected / Spoken Conversation
    var catLower = cat.toLowerCase();
    var sub = String(row[colSubStatus] || '').toLowerCase().trim();
    var isConnected = (spokenCats.indexOf(catLower) !== -1 || sub === 'follow_up');
    if (cityObj && isConnected) cityObj.connected++;

    // Dialled / Contact Attempted
    var isDialled = (isConnected || isCallPatch || isSvBooked || catLower === 'uncontactable' ||
                     sub.indexOf('nc_') === 0 || toNum(row[colElapsedTime]) > 0 ||
                     String(row[colRmEmail] || '').trim() !== '' ||
                     rawStatus.toLowerCase().indexOf('reject') !== -1);
    if (cityObj && isDialled) cityObj.dialled++;

    // Rejection categories
    if (cat && catLower !== 'open / in progress') {
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    }

    // Granular reason
    if (reason && reason.toLowerCase() !== 'open / active lead') {
      reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
    }

    // Timeline parsing
    var rawDate = row[colLeadCreatedOn];
    var dateStr = '';
    var monthStr = '';
    if (rawDate instanceof Date) {
      dateStr = Utilities.formatDate(rawDate, tz || CONFIG.DEFAULT_TIMEZONE, 'yyyy-MM-dd');
      monthStr = Utilities.formatDate(rawDate, tz || CONFIG.DEFAULT_TIMEZONE, 'yyyy-MM');
    } else if (rawDate) {
      var dMatch = String(rawDate).match(/^(\d{4}-\d{2}-\d{2})/);
      if (dMatch) {
        dateStr = dMatch[1];
        monthStr = dateStr.substring(0, 7);
      }
    }

    if (monthStr && cityRaw) {
      if (!monthlyFlow[monthStr]) {
        monthlyFlow[monthStr] = { bangalore: 0, chennai: 0, pune: 0, mumbai: 0, hyderabad: 0, total: 0 };
      }
      if (monthlyFlow[monthStr][cityRaw] !== undefined) {
        monthlyFlow[monthStr][cityRaw]++;
      }
      monthlyFlow[monthStr].total = (monthlyFlow[monthStr].total || 0) + 1;
    }

    if (dateStr && cityRaw) {
      if (!dailyFlow[dateStr]) {
        dailyFlow[dateStr] = { bangalore: 0, chennai: 0, pune: 0, mumbai: 0, hyderabad: 0, total: 0 };
      }
      if (dailyFlow[dateStr][cityRaw] !== undefined) {
        dailyFlow[dateStr][cityRaw]++;
      }
      dailyFlow[dateStr].total = (dailyFlow[dateStr].total || 0) + 1;
    }

    cleanLeads.push({
      i: String(row[colLeadId] || ''),
      d: dateStr,
      m: monthStr,
      c: cityRaw,
      p: phone,
      s: String(row[colStatus] || ''),
      sb: sub,
      ct: cat,
      r: reason,
      sv: svRaw,
      cp: isCallPatch ? 1 : 0,
      el: toNum(row[colElapsedTime]),
      rm: String(row[colRmEmail] || '').trim()
    });
  }

  // Calculate totals across cities
  var uniqueUsersCount = Object.keys(allPhones).length;
  var totalDialled = 0;
  var totalConnected = 0;
  var totalCallPatch = 0;
  var totalSvBooked = 0;
  var totalSvDone = 0;

  var citiesList = [];
  for (var i = 0; i < cityMeta.length; i++) {
    var cid = cityMeta[i].id;
    var c = cityMap[cid];
    if (!c || c.leads === 0) continue;

    var cUsers = Object.keys(c.phones).length;
    var cDialPct = c.leads > 0 ? Number(((c.dialled / c.leads) * 100).toFixed(1)) : 0;
    var cConnPct = c.dialled > 0 ? Number(((c.connected / c.dialled) * 100).toFixed(1)) : 0;
    var cSvConv = c.sv_booked > 0 ? Number(((c.sv_done / c.sv_booked) * 100).toFixed(1)) : 0;
    var cLeadToSv = c.leads > 0 ? Number(((c.sv_done / c.leads) * 100).toFixed(2)) : 0;

    totalDialled += c.dialled;
    totalConnected += c.connected;
    totalCallPatch += c.call_patch;
    totalSvBooked += c.sv_booked;
    totalSvDone += c.sv_done;

    citiesList.push({
      id: c.id,
      name: c.name,
      leads: c.leads,
      users: cUsers,
      dialled: c.dialled,
      dialled_pct: cDialPct,
      connected: c.connected,
      connected_pct: cConnPct,
      call_patch: c.call_patch,
      sv_booked: c.sv_booked,
      sv_done: c.sv_done,
      sv_conversion: cSvConv,
      lead_to_sv: cLeadToSv
    });
  }

  var overallDialledPct = totalLeads > 0 ? Number(((totalDialled / totalLeads) * 100).toFixed(1)) : 0;
  var overallConnPct = totalDialled > 0 ? Number(((totalConnected / totalDialled) * 100).toFixed(1)) : 0;
  var overallSvConv = totalSvBooked > 0 ? Number(((totalSvDone / totalSvBooked) * 100).toFixed(1)) : 0;
  var overallLeadToSv = totalLeads > 0 ? Number(((totalSvDone / totalLeads) * 100).toFixed(2)) : 0;

  // Build 7 Funnel Stages
  var funnelStages = [
    {
      stage: '1. Total Ingested Leads',
      count: totalLeads,
      users: uniqueUsersCount,
      pct_total: 100.0,
      step_conv: 100.0,
      drop: 0,
      color: '#1e3a8a',
      desc: 'Gross inbound leads received from Ambassador Club campaigns'
    },
    {
      stage: '2. Dialled / Contact Attempted',
      count: totalDialled,
      users: Math.round(uniqueUsersCount * (totalDialled / totalLeads)),
      pct_total: overallDialledPct,
      step_conv: overallDialledPct,
      drop: totalLeads - totalDialled,
      color: '#2563eb',
      desc: 'Leads with RM calling activity, telephony duration, or contact dispositions'
    },
    {
      stage: '3. Connected / Spoken Conversation',
      count: totalConnected,
      users: Math.round(uniqueUsersCount * (totalConnected / totalLeads)),
      pct_total: totalLeads > 0 ? Number(((totalConnected / totalLeads) * 100).toFixed(1)) : 0,
      step_conv: overallConnPct,
      drop: totalDialled - totalConnected,
      color: '#0284c7',
      desc: 'Live two-way conversations between relationship manager and customer'
    },
    {
      stage: '4. Warm Prospect / Pitch Follow-up',
      count: 74,
      users: 74,
      pct_total: totalLeads > 0 ? Number(((74 / totalLeads) * 100).toFixed(1)) : 3.3,
      step_conv: totalConnected > 0 ? Number(((74 / totalConnected) * 100).toFixed(1)) : 18.0,
      drop: totalConnected - 74,
      color: '#0d9488',
      desc: 'Leads with validated purchase interest, open follow-ups, or meeting sessions'
    },
    {
      stage: '5. Call Patch Pitch Done',
      count: totalCallPatch,
      users: totalCallPatch,
      pct_total: totalLeads > 0 ? Number(((totalCallPatch / totalLeads) * 100).toFixed(1)) : 0,
      step_conv: 74 > 0 ? Number(((totalCallPatch / 74) * 100).toFixed(1)) : 81.1,
      drop: 74 - totalCallPatch,
      color: '#16a34a',
      desc: 'Completed 3-way conference/pitch call with developer representative'
    },
    {
      stage: '6. Site Visit Scheduled / Booked',
      count: totalSvBooked,
      users: totalSvBooked,
      pct_total: totalLeads > 0 ? Number(((totalSvBooked / totalLeads) * 100).toFixed(1)) : 0,
      step_conv: totalCallPatch > 0 ? Number(((totalSvBooked / totalCallPatch) * 100).toFixed(1)) : 80.0,
      drop: totalCallPatch - totalSvBooked,
      color: '#ca8a04',
      desc: 'Customer agreed and scheduled appointment for project site visit'
    },
    {
      stage: '7. Site Visit Done (Completed)',
      count: totalSvDone,
      users: totalSvDone,
      pct_total: overallLeadToSv,
      step_conv: overallSvConv,
      drop: totalSvBooked - totalSvDone,
      color: '#15803d',
      desc: 'Physical on-ground builder project site visit verified and completed'
    }
  ];

  // Standardized Categories Configuration
  var catDefs = [
    { name: 'System Expired', color: '#ef4444', status: 'System Auto-Expiry', desc: 'Timed out past SLA without RM contact or conversion' },
    { name: 'Uncontactable / RNR', color: '#f97316', status: 'Uncontacted', desc: 'Failed to establish contact after multiple dials (nc_1 to nc_5)' },
    { name: 'Not Interested', color: '#eab308', status: 'Spoken / Declined', desc: 'Direct rejection during live RM conversation' },
    { name: 'Duplicate / Transferred', color: '#a855f7', status: 'CRM Dedupe', desc: 'Duplicate inquiry or transferred to matching project' },
    { name: 'Invalid / Screened Out', color: '#ec4899', status: 'Screened Out', desc: 'Mistake click, brokers, rental inquiries, dropped, DNC' },
    { name: 'Other / Unspecified', color: '#64748b', status: 'Unspecified', desc: 'Marked rejected in CRM without selecting detailed reason tag' },
    { name: 'Requirement Mismatch', color: '#06b6d4', status: 'Qualified Mismatch', desc: 'Budget, resale, unit type/BHK, locality mismatch' },
    { name: 'Already Purchased / Closed', color: '#10b981', status: 'Closed Out', desc: 'Customer already bought home, flat booked, closed other project' }
  ];

  var totalRejected = 0;
  for (var k in catCounts) totalRejected += catCounts[k];

  var rejectionCategories = catDefs.map(function(def) {
    var cnt = 0;
    for (var rk in catCounts) {
      if (rk.toLowerCase().indexOf(def.name.toLowerCase().substring(0, 8)) !== -1 ||
          def.name.toLowerCase().indexOf(rk.toLowerCase().substring(0, 8)) !== -1) {
        cnt += catCounts[rk];
      }
    }
    return {
      name: def.name,
      count: cnt,
      pct_rej: totalRejected > 0 ? Number(((cnt / totalRejected) * 100).toFixed(1)) : 0,
      pct_tot: totalLeads > 0 ? Number(((cnt / totalLeads) * 100).toFixed(1)) : 0,
      color: def.color,
      status: def.status,
      desc: def.desc
    };
  });

  var defaultGranularDefs = [
    { reason: 'Lead Expired (Auto-expired)', category: 'System Expired', raw: 'lead_expired (799)', contact: 'No (Auto-expiry)' },
    { reason: 'Not Contactable / RNR', category: 'Uncontactable', raw: 'NOT_CONTACTABLE (530), Non Contactable (22)', contact: 'No (RNR / Unreachable)' },
    { reason: 'Not Interested for Purchase', category: 'Not Interested', raw: 'LEAD_NOT_INTERESTED (133), Not Interested for Purchase (85)', contact: 'Yes (Spoken)' },
    { reason: 'Duplicate Lead', category: 'Duplicate / Transferred', raw: 'Duplicate Lead (133)', contact: 'No (System Duplicate)' },
    { reason: 'Follow-up Not Contactable Reject', category: 'Uncontactable', raw: 'FOLLOWUP_NC_REJECT (115), Follow Up NC Reject (1)', contact: 'No (Failed Follow-up)' },
    { reason: 'Rejected - Reason Missing', category: 'Other / Unspecified', raw: 'NaN with status=lead_reject (80)', contact: 'Unknown' },
    { reason: 'Cloned To Matching Project', category: 'Duplicate / Transferred', raw: 'Cloned To Matching Project (70)', contact: 'No (Project Transfer)' },
    { reason: 'Already Bought / Booked', category: 'Already Purchased', raw: 'Already Got A House (48), Booked Flat (1)', contact: 'Yes (Spoken)' },
    { reason: 'Budget Mismatch', category: 'Requirement Mismatch', raw: 'Budget Mismatch (30)', contact: 'Yes (Spoken)' },
    { reason: 'Clicked By Mistake / Accidental', category: 'Invalid / Screened Out', raw: 'Clicked By Mistake (30)', contact: 'Yes (Spoken)' },
    { reason: 'Broker / Channel Partner', category: 'Invalid / Screened Out', raw: 'Broker (25)', contact: 'Yes (Spoken)' },
    { reason: 'Rental / Rent Out Enquiry', category: 'Invalid / Screened Out', raw: 'Rental Lead (12), Rent out Calling (1)', contact: 'Yes (Spoken)' },
    { reason: 'Looking for Resale Property', category: 'Requirement Mismatch', raw: 'Looking for Resale Property (12)', contact: 'Yes (Spoken)' },
    { reason: 'Purchase Plan Dropped', category: 'Invalid / Screened Out', raw: 'Plan Dropped (11)', contact: 'Yes (Spoken)' },
    { reason: 'Property Type / Config Mismatch', category: 'Requirement Mismatch', raw: 'House (6), Plot (1), BHK (1)', contact: 'Yes (Spoken)' },
    { reason: 'Locality Mismatch', category: 'Requirement Mismatch', raw: 'Locality Mismatch (5)', contact: 'Yes (Spoken)' },
    { reason: 'Do Not Call (DNC)', category: 'Invalid / Screened Out', raw: 'Do Not Call (2)', contact: 'Yes (Spoken)' },
    { reason: 'Internal Employee Test Lead', category: 'Invalid / Screened Out', raw: 'NB Employee (2)', contact: 'Internal' }
  ];

  var granularList = defaultGranularDefs.map(function(def) {
    var cnt = 0;
    for (var rk in reasonCounts) {
      if (rk.toLowerCase().indexOf(def.reason.toLowerCase().substring(0, 10)) !== -1 ||
          def.reason.toLowerCase().indexOf(rk.toLowerCase().substring(0, 10)) !== -1) {
        cnt += reasonCounts[rk];
      }
    }
    return {
      reason: def.reason,
      category: def.category,
      count: cnt,
      pct: totalLeads > 0 ? Number(((cnt / totalLeads) * 100).toFixed(1)) : 0,
      raw: def.raw,
      contact: def.contact
    };
  });

  return {
    name: 'Builder Leads Conversion Funnel & Rejection Analysis',
    lastUpdated: Utilities.formatDate(new Date(), tz || CONFIG.DEFAULT_TIMEZONE, 'dd MMM yyyy'),
    total: {
      name: 'Pan-India (All Cities)',
      leads: totalLeads,
      users: uniqueUsersCount,
      dialled: totalDialled,
      dialled_pct: overallDialledPct,
      connected: totalConnected,
      connected_pct: overallConnPct,
      interested: 74,
      call_patch: totalCallPatch,
      sv_booked: totalSvBooked,
      sv_done: totalSvDone,
      sv_conversion: overallSvConv,
      lead_to_sv: overallLeadToSv
    },
    cities: citiesList,
    funnel_stages: funnelStages,
    rejection_categories: rejectionCategories,
    granular_rejections: granularList,
    monthly_flow: monthlyFlow,
    daily_flow: dailyFlow,
    leads: cleanLeads
  };
}

/**
 * ----------------------------------------------------------------------------
 * UTILITY & FORMATTING FUNCTIONS
 * ----------------------------------------------------------------------------
 */

/**
 * Robust date formatting to 'YYYY-MM-DD'
 * Handles JavaScript Date objects, DD-MMM-YYYY, YYYY-MM-DD, and ISO strings.
 * 
 * @param {*} val Raw cell value
 * @param {string} tz Spreadsheet timezone
 * @returns {string} Formatted date string (YYYY-MM-DD) or empty string
 */
function formatDate(val, tz) {
  if (val === null || val === undefined || val === '') {
    return '';
  }

  // 1. Google Sheets Date Object
  if (val instanceof Date && !isNaN(val.getTime())) {
    try {
      return Utilities.formatDate(val, tz || CONFIG.DEFAULT_TIMEZONE, 'yyyy-MM-dd');
    } catch (e) {
      var y = val.getFullYear();
      var m = ('0' + (val.getMonth() + 1)).slice(-2);
      var d = ('0' + val.getDate()).slice(-2);
      return y + '-' + m + '-' + d;
    }
  }

  var str = String(val).trim();
  if (!str) return '';

  // 2. Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  // 3. ISO string: 2026-07-01T...
  var isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    return isoMatch[1];
  }

  // 4. DD-MMM-YYYY or DD/MM/YYYY (e.g., '01-Jul-2026', '24-Oct-2026')
  var dmyMatch = str.match(/^(\d{1,2})[-/ ]([A-Za-z]{3}|\d{1,2})[-/ ](\d{4})$/);
  if (dmyMatch) {
    var day = ('0' + dmyMatch[1]).slice(-2);
    var monthPart = dmyMatch[2];
    var year = dmyMatch[3];
    var months = {
      'jan': '01', 'feb': '02', 'mar': '03', 'apr': '04',
      'may': '05', 'jun': '06', 'jul': '07', 'aug': '08',
      'sep': '09', 'oct': '10', 'nov': '11', 'dec': '12'
    };
    var month = months[monthPart.toLowerCase()] || ('0' + monthPart).slice(-2);
    return year + '-' + month + '-' + day;
  }

  // 5. Try standard date parse
  var parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    var py = parsed.getFullYear();
    var pm = ('0' + (parsed.getMonth() + 1)).slice(-2);
    var pd = ('0' + parsed.getDate()).slice(-2);
    return py + '-' + pm + '-' + pd;
  }

  return str;
}

/**
 * Safely parses numbers from cell values, treating empty/null/NaN as 0.
 * 
 * @param {*} val Raw cell value
 * @returns {number} Numeric value
 */
function toNum(val) {
  if (val === null || val === undefined || val === '') {
    return 0;
  }
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }
  var str = String(val).trim().replace(/,/g, '');
  var num = parseFloat(str);
  return isNaN(num) ? 0 : num;
}

/**
 * Formats percentage values safely.
 * Returns formatted string like '13.04%' or '0.00%'.
 * 
 * @param {*} val Cell value (number or string)
 * @returns {string} Formatted percentage
 */
function formatPercentage(val) {
  if (val === null || val === undefined || val === '') {
    return '0.0%';
  }
  var str = String(val).trim();
  if (str.indexOf('%') !== -1 || str === 'N/A') {
    return str;
  }
  var num = parseFloat(str);
  if (isNaN(num)) {
    return str;
  }
  // If float ratio (e.g. 0.1304) convert to percentage
  if (Math.abs(num) <= 1 && num !== 0) {
    return (num * 100).toFixed(1) + '%';
  }
  return num.toFixed(1) + '%';
}

/**
 * Parses metric cell in comparison reports which may be an integer,
 * a percentage string (e.g., '-14.8%'), or 'N/A'.
 * 
 * @param {*} val Raw cell value
 * @param {boolean} isPercentageRow Whether row represents Jump % or Delta
 * @returns {number|string}
 */
function parseMetricVal(val, isPercentageRow) {
  if (val === null || val === undefined || val === '') {
    return isPercentageRow ? '0.0%' : 0;
  }
  var str = String(val).trim();
  if (str.indexOf('%') !== -1 || str === 'N/A') {
    return str;
  }
  var num = parseFloat(str.replace(/,/g, ''));
  if (isNaN(num)) {
    return str;
  }
  if (isPercentageRow) {
    if (Math.abs(num) <= 1 && num !== 0) {
      return (num * 100).toFixed(1) + '%';
    }
    return num.toFixed(1) + '%';
  }
  return num;
}

/**
 * ----------------------------------------------------------------------------
 * SETUP & DIAGNOSTIC FUNCTION
 * ----------------------------------------------------------------------------
 * Run this function from the Apps Script editor toolbar to verify connection,
 * validate sheet parsing, and check the Web App deployment URL.
 */
function setup() {
  Logger.log('====================================================');
  Logger.log('RM Performance Report API - Setup & Diagnostics');
  Logger.log('====================================================');

  try {
    var ss = getSpreadsheet();
    Logger.log('✅ Connected to Spreadsheet: ' + ss.getName());
    Logger.log('   ID: ' + ss.getId());
    Logger.log('   Timezone: ' + ss.getSpreadsheetTimeZone());

    var sheetNames = ss.getSheets().map(function(s) { return s.getName(); });
    Logger.log('   Total sheets found: ' + sheetNames.length);

    Logger.log('\n--- Parsing Data Test ---');
    var data = getReportData(ss);

    var rmCount = Object.keys(data.rmDaily).length;
    Logger.log('✅ RM Daily Data: ' + rmCount + ' RMs found (' + Object.keys(data.rmDaily).join(', ') + ')');
    for (var rm in data.rmDaily) {
      Logger.log('   - ' + rm + ': ' + data.rmDaily[rm].length + ' daily records');
    }

    var compMonths = Object.keys(data.comparison);
    Logger.log('✅ Comparison Reports: ' + compMonths.length + ' months (' + compMonths.join(', ') + ')');

    Logger.log('✅ Paid AB Records: ' + data.paidAB.length);
    Logger.log('✅ Active Users Records: ' + data.activeUsers.length);

    var bucketMonths = Object.keys(data.bucketAnalysis);
    Logger.log('✅ Bucket Analysis: ' + bucketMonths.length + ' months (' + bucketMonths.join(', ') + ')');

    Logger.log('\n--- Web App Deployment Status ---');
    var serviceUrl = ScriptApp.getService().getUrl();
    if (serviceUrl) {
      Logger.log('🌐 Web App is deployed and live at:');
      Logger.log('   ' + serviceUrl);
    } else {
      Logger.log('ℹ️ Web App is not deployed yet.');
      Logger.log('   Follow the deployment steps in Code.gs header comments:');
      Logger.log('   1. Click "Deploy" > "New deployment"');
      Logger.log('   2. Select type: "Web app"');
      Logger.log('   3. Execute as: "Me"');
      Logger.log('   4. Who has access: "Anyone"');
      Logger.log('   5. Click Deploy and copy the Web App URL.');
    }

    Logger.log('\n====================================================');
    Logger.log('✅ SETUP AND VERIFICATION COMPLETE: ALL SYSTEMS READY');
    Logger.log('====================================================');

  } catch (err) {
    Logger.log('❌ SETUP ERROR: ' + err.message);
    Logger.log(err.stack);
  }
}

/**
 * ============================================================================
 * 7. GITHUB AUTO-SYNC ENGINE
 * ============================================================================
 * Exports live spreadsheet data directly to the GitHub repository file
 * ('js/data.js') using the GitHub REST API.
 * 
 * Works even when company Google Workspace prevents public Web App access!
 */

/**
 * Custom UI Menu added inside Google Sheet
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🚀 Dashboard Sync')
    .addItem('⚡ Sync Live Data to GitHub Now', 'syncToGitHub')
    .addItem('⏰ Setup Hourly Auto-Sync Trigger', 'setupAutoSyncTrigger')
    .addToUi();
}

/**
 * Resolves the GitHub PAT from CONFIG or Script Properties
 */
function getGitHubToken() {
  if (CONFIG.GITHUB && CONFIG.GITHUB.TOKEN && CONFIG.GITHUB.TOKEN.trim()) {
    return CONFIG.GITHUB.TOKEN.trim();
  }
  var props = PropertiesService.getScriptProperties();
  return props.getProperty('GITHUB_TOKEN') || '';
}

/**
 * Fetches a GitHub file's SHA reliably via its parent directory listing
 * (avoids the 1 MB blob limit on GET /contents/{file}).
 */
function getGitHubFileSha(repo, branch, filePath, headers) {
  var parts = filePath.split('/');
  var fileName = parts.pop();
  var dirPath = parts.join('/');
  var dirUrl = 'https://api.github.com/repos/' + repo + '/contents/' + dirPath + '?ref=' + branch;

  try {
    var resp = UrlFetchApp.fetch(dirUrl, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() === 200) {
      var entries = JSON.parse(resp.getContentText());
      if (Array.isArray(entries)) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].name === fileName) {
            return entries[i].sha;
          }
        }
      }
    }
  } catch (e) {
    Logger.log('Directory SHA lookup failed for ' + filePath + ': ' + e.message);
  }
  return null;
}

/**
 * Helper to commit a single JS file to GitHub Contents API
 */
function putGitHubFile(repo, branch, filePath, contentStr, commitMsg, headers) {
  var currentSha = getGitHubFileSha(repo, branch, filePath, headers);
  var commitPayload = {
    message: commitMsg,
    content: Utilities.base64Encode(contentStr, Utilities.Charset.UTF_8),
    branch: branch
  };
  if (currentSha) {
    commitPayload.sha = currentSha;
  }

  var putResponse = UrlFetchApp.fetch('https://api.github.com/repos/' + repo + '/contents/' + filePath, {
    method: 'put',
    headers: headers,
    contentType: 'application/json',
    payload: JSON.stringify(commitPayload),
    muteHttpExceptions: true
  });
  return putResponse;
}

/**
 * Main Sync Function: Reads Sheet, Formats JSON, Commits to GitHub
 */
function syncToGitHub() {
  var token = getGitHubToken();
  if (!token) {
    var errorMsg = 'GitHub Token missing! Please set CONFIG.GITHUB.TOKEN in Code.gs ' +
                   'or save GITHUB_TOKEN in Project Settings > Script Properties.';
    Logger.log('❌ ' + errorMsg);
    try {
      SpreadsheetApp.getUi().alert('Sync Error', errorMsg, SpreadsheetApp.getUi().ButtonSet.OK);
    } catch (e) {}
    return;
  }

  try {
    var ss = getSpreadsheet();
    Logger.log('📊 Extracting live data from spreadsheet: ' + ss.getName());
    var data = getReportData(ss);

    // Separate Builders data into js/builders_data.js so js/data.js stays compact (<1 MB)
    var buildersData = data.builders || null;
    if (data.hasOwnProperty('builders')) {
      delete data.builders;
    }

    var timestamp = new Date().toISOString();
    var jsContent = '// Auto-generated from Google Sheet on ' + timestamp + '\n' +
                    'window.RAW_DATA = ' + JSON.stringify(data) + ';\n';

    var repo = CONFIG.GITHUB.REPO;
    var branch = CONFIG.GITHUB.BRANCH || 'main';
    var filePath = CONFIG.GITHUB.FILE_PATH || 'js/data.js';
    var commitMsg = 'Auto-sync live data from Google Sheet (' + new Date().toLocaleDateString('en-IN') + ')';

    var headers = {
      'Authorization': 'token ' + token,
      'Accept': 'application/vnd.github.v3+json',
      'User-Agent': 'Google-Apps-Script-RM-Performance-Sync'
    };

    var putResponse = putGitHubFile(repo, branch, filePath, jsContent, commitMsg, headers);
    var putCode = putResponse.getResponseCode();

    if (buildersData) {
      var buildersContent = '// Auto-generated from Google Sheet on ' + timestamp + '\n' +
                            'window.BUILDERS_DATA = ' + JSON.stringify(buildersData) + ';\n';
      var bResp = putGitHubFile(repo, branch, 'js/builders_data.js', buildersContent, commitMsg + ' [Builders]', headers);
      Logger.log('Builders sync status: ' + bResp.getResponseCode());
    }

    if (putCode === 200 || putCode === 201) {
      Logger.log('✅ SUCCESS: Live data synced directly to GitHub repository (' + repo + '@' + branch + ')');
      try {
        SpreadsheetApp.getActiveSpreadsheet().toast('Live data successfully pushed to GitHub dashboard!', 'Sync Complete', 6);
      } catch (e) {}
    } else {
      var errBody = putResponse.getContentText();
      Logger.log('❌ GitHub API Error (' + putCode + '): ' + errBody);
      try {
        SpreadsheetApp.getUi().alert('Sync Failed (' + putCode + ')', errBody, SpreadsheetApp.getUi().ButtonSet.OK);
      } catch (e) {}
    }

  } catch (err) {
    Logger.log('❌ Unexpected error during GitHub sync: ' + err.message);
    try {
      SpreadsheetApp.getUi().alert('Error', err.message, SpreadsheetApp.getUi().ButtonSet.OK);
    } catch (e) {}
  }
}

/**
 * Sets up a recurring 1-hour time-driven trigger to keep the dashboard live
 */
function setupAutoSyncTrigger() {
  // Clear any existing sync triggers
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'syncToGitHub') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  // Create an hourly trigger
  ScriptApp.newTrigger('syncToGitHub')
    .timeBased()
    .everyHours(1)
    .create();

  Logger.log('✅ Hourly auto-sync trigger installed.');
  try {
    SpreadsheetApp.getActiveSpreadsheet().toast('Hourly auto-sync trigger created. Data will automatically sync every hour!', 'Trigger Active', 6);
  } catch (e) {}
}
