/**
 * =========================================================================
 * HỆ THỐNG HỖ TRỢ GIẢI QUYẾT ÁN
 * TỆP: 1_CauHinh.gs — Cấu hình hệ thống, Xác thực tài khoản & Phân quyền đơn vị
 * =========================================================================
 */

var APP_CONFIG = {
  TEN_UNG_DUNG: "HỆ THỐNG HỖ TRỢ GIẢI QUYẾT ÁN",
  VERSION: "10.1.0",
  TIMEZONE: "Asia/Ho_Chi_Minh",
  FORMAT_VN: "dd/MM/yyyy",
  FORMAT_ISO: "yyyy-MM-dd",
  FORMAT_DATETIME: "dd/MM/yyyy HH:mm:ss",
  DIA_CHI_TOA_MAC_DINH: "Trụ sở Tòa án nhân dân",

  // ID Thư mục mẫu gốc để tự động nhân bản sang tài khoản mới (nếu triển khai)
  MASTER_VAULT_AN_ID: "",
  MASTER_VAULT_DON_ID: "",

  // Thời hạn chuẩn bị xét xử / chuẩn bị xét đơn ban đầu (Tháng)
  DEADLINES_INIT: {
    "1. Hình sự": 1,
    "2. Dân sự": 4,
    "3. Hôn nhân": 4,
    "4. Kinh doanh": 2,
    "5. Lao động": 2,
    "6. Hành chính": 4,
    "7. Việc dân sự": 1,
    "8. Hòa giải đối thoại": 1
  },

  // Thời hạn gia hạn chuẩn bị xét xử tối đa (Tháng)
  DEADLINES_EXT: {
    "1. Hình sự": 1,
    "2. Dân sự": 2,
    "3. Hôn nhân": 2,
    "4. Kinh doanh": 1,
    "5. Lao động": 1,
    "6. Hành chính": 2,
    "7. Việc dân sự": 1,
    "8. Hòa giải đối thoại": 1
  }
};

// =========================================================================
// 1. KHỞI TẠO MENU TRÊN GOOGLE SHEETS & WEB APP ENDPOINT
// =========================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Quản lý án")
    .addItem("Mở ứng dụng (Cửa sổ lớn)", "moGiaoDienChinh")
    .addSeparator()
    .addItem("Khởi tạo & Cập nhật cấu trúc CSDL", "khoiTaoCoSoDuLieu")
    .addItem("Đồng bộ quyền Drive cho tài khoản đơn vị", "TOOL_DongBoQuyenThuKy")
    .addItem("Tự động tạo cây thư mục & Nhân bản kho mẫu", "TOOL_TuDongTaoCayThuMucVaNhanBanMau")
    .addSeparator()
    .addItem("Kiểm kê & Đánh số 64 Biểu mẫu", "TOOL_KiemKeVaDanhSoBieuMau")
    .addItem("Dọn dẹp đương sự mồ côi", "api_DonDepDuongSuMoCoi")
    .addSeparator()
    .addItem("Tẩy trắng dữ liệu để chuyển giao (Reset)", "TOOL_TayTrangDuLieuChuyenGiao")
    .addToUi();
}

function moGiaoDienChinh() {
  var template = HtmlService.createTemplateFromFile('UI_Chinh');
  var output = template.evaluate();
  output.setTitle('Hệ thống hỗ trợ giải quyết án')
        .setWidth(1650)
        .setHeight(950)
        .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);

  SpreadsheetApp.getUi().showModalDialog(output, " ");
}

function doGet(e) {
  var template = HtmlService.createTemplateFromFile('UI_Chinh');
  var output = template.evaluate();
  output.setTitle('Hệ thống hỗ trợ giải quyết án')
        .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  return output;
}

// =========================================================================
// 2. KHỞI TẠO / CẬP NHẬT CƠ SỞ DỮ LIỆU & THAM SỐ HỆ THỐNG
// =========================================================================

function khoiTaoCoSoDuLieu() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetLocale('vi');

  var cauTruc = {
    "0_SoNhanDon": ["ID_Don", "Số đơn", "Ngày nhận", "Phân loại án", "Quan hệ tranh chấp", "Giá trị tranh chấp", "Hướng xử lý", "Thẩm phán phân công", "Tạm ứng án phí", "Trạng thái", "Ghi chú"],
    "0_DuongSuDon": ["ID_Don", "Tư cách (Tiền tố tụng)", "Xưng hô", "Họ Tên", "Năm Sinh", "Địa Chỉ", "Điện Thoại", "CCCD", "Người đại diện"],
    "1_SoThuLy": ["ID_VuAn", "Số Thụ Lý", "Ngày Thụ Lý", "Loại Án", "Quan Hệ / Tội Danh", "Hạn Giải Quyết", "Trạng Thái", "Link Drive", "Ghi Chú", "QLTA_Status", "CONG_BO_Status", "Ngay_Tac_Dong_Cuoi", "Kết Quả Giải Quyết", "Nguồn dữ liệu", "Thẩm phán"],
    "2_DuongSu": ["ID_VuAn", "Tư cách", "Xưng Hô", "Họ Tên", "Năm Sinh", "Địa Chỉ", "Điện Thoại", "CCCD", "Người đại diện", "Ngày ủy quyền"],
    "3_LichTrinh": ["ID_Lich", "ID_VuAn", "Ngày Giờ", "Nội Dung Công Việc", "Trạng Thái", "Ghi Chú", "Calendar_ID"],
    "4_NhatKy": ["ID_VuAn", "Thời Gian", "Sự Kiện", "Chi Tiết"],
    "5_CaiDat": ["Tên Biến", "Giá Trị"],
    "5_TaiKhoan": ["Email", "Họ và tên", "Vai trò", "Phạm vi xem (Emails)", "Trạng thái", "Ghi chú"],
    "6_Placeholder": ["Số thứ tự", "Placeholder", "Định nghĩa", "Hướng dẫn sử dụng"],
    "7_BieuMau": ["Tên biểu mẫu", "Nhắc Thời gian", "Nhắc Địa điểm"]
  };

  var allSheetNames = Object.keys(cauTruc);
  for (var k = allSheetNames.length - 1; k >= 0; k--) {
    var tenSheet = allSheetNames[k];
    var sheet = ss.getSheetByName(tenSheet);
    if (!sheet) {
      sheet = ss.insertSheet(tenSheet, 0);
    }
    sheet.getRange(1, 1, 1, cauTruc[tenSheet].length).setValues([cauTruc[tenSheet]])
         .setFontWeight("bold").setBackground("#1a73e8").setFontColor("#ffffff").setHorizontalAlignment("center");
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, cauTruc[tenSheet].length);
  }

  var sheetConfig = ss.getSheetByName("5_CaiDat");
  var existing = sheetConfig.getRange("A:A").getValues().flat();

  var currentOwnerEmail = "";
  try {
    currentOwnerEmail = Session.getEffectiveUser().getEmail() || "";
  } catch (eMail) {}

  var defaultSettings = {
    "TEN_THAM_PHAN": "",
    "EMAIL_THAM_PHAN": currentOwnerEmail,
    "TEN_TOA_AN": "Tòa án nhân dân",
    "DIA_CHI_TOA": APP_CONFIG.DIA_CHI_TOA_MAC_DINH,
    "CO_QUAN_THADS": "",
    "CHUC_VU": "Thẩm phán",
    "DS_THU_KY": JSON.stringify([]),
    "ID_THUMUC_AN": "",
    "ID_THUMUC_MAU": "",
    "GEMINI_API_KEY": "",
    "ID_EXCEL_DON": "",
    "ID_THUMUC_DON": "",
    "ID_THUMUC_MAU_DON": "",
    "AUTO_SYNC": "TRUE"
  };

  for (var key in defaultSettings) {
    if (!existing.includes(key)) {
      sheetConfig.appendRow([key, defaultSettings[key]]);
    }
  }

  backend_SyncPlaceholdersToSheet();
  CacheService.getScriptCache().remove("APP_CONFIG_V80");
  CacheService.getScriptCache().remove("APP_ACCOUNTS_V10");
  SpreadsheetApp.getUi().alert("Đã khởi tạo và cập nhật cấu trúc cơ sở dữ liệu thành công.");
}

function getConfigFromSheet() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get("APP_CONFIG_V80");
  if (cached) {
    try { return JSON.parse(cached); } catch (e) {}
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("5_CaiDat");
  if (!sheet) return {};

  var data = sheet.getDataRange().getValues();
  var config = {};
  for (var i = 1; i < data.length; i++) {
    if (data[i][0]) config[data[i][0].toString().trim()] = data[i][1] ? data[i][1].toString().trim() : "";
  }

  if (!config["DIA_CHI_TOA"] || config["DIA_CHI_TOA"].trim() === "" || config["DIA_CHI_TOA"] === "Trụ sở Tòa án") {
    config["DIA_CHI_TOA"] = APP_CONFIG.DIA_CHI_TOA_MAC_DINH;
  }

  if (!config["EMAIL_THAM_PHAN"] || config["EMAIL_THAM_PHAN"].trim() === "") {
    try {
      config["EMAIL_THAM_PHAN"] = Session.getEffectiveUser().getEmail() || "";
    } catch (e) {}
  }

  cache.put("APP_CONFIG_V80", JSON.stringify(config), 21600);
  return config;
}

function updateConfigInSheet(settings) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("5_CaiDat");
  if (!sheet) return false;

  var data = sheet.getDataRange().getValues();
  for (var key in settings) {
    var found = false;
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] && data[i][0].toString().trim() === key) {
        sheet.getRange(i + 1, 2).setValue(settings[key]);
        found = true;
        break;
      }
    }
    if (!found) sheet.appendRow([key, settings[key]]);
  }

  CacheService.getScriptCache().remove("APP_CONFIG_V80");
  return true;
}

// =========================================================================
// 3. QUẢN TRỊ BẢNG TÀI KHOẢN (5_TaiKhoan) & PHÂN QUYỀN 2 CẤP
// =========================================================================

function auth_NormalizeText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/^(thẩm phán|tham phan|ông\/bà|ong\/ba|ông|ong|bà|ba|anh|chị|chi|tp\.)\s*[:.\-]?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function auth_LoadAccountsFromSheet() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get("APP_ACCOUNTS_V10");
  if (cached) {
    try { return JSON.parse(cached); } catch (e) {}
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("5_TaiKhoan");
  if (!sheet || sheet.getLastRow() < 2) return [];

  var data = sheet.getDataRange().getValues();
  var list = [];
  for (var i = 1; i < data.length; i++) {
    var email = String(data[i][0] || "").trim().toLowerCase();
    if (!email) continue;
    var rawRole = String(data[i][2] || "THAM_PHAN").trim().toUpperCase();
    var rawScope = String(data[i][3] || "").trim();
    var status = String(data[i][4] || "Hoạt động").trim();

    var scopeEmails = rawScope === "*"
      ? ["*"]
      : rawScope.split(/[,;\n]+/).map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);

    list.push({
      email: email,
      hoTen: String(data[i][1] || "").trim(),
      vaiTro: rawRole,
      phamViRaw: rawScope,
      scopeEmails: scopeEmails,
      trangThai: status,
      ghiChu: String(data[i][5] || "").trim()
    });
  }

  cache.put("APP_ACCOUNTS_V10", JSON.stringify(list), 3600);
  return list;
}

function auth_GetAccountsList() {
  return auth_LoadAccountsFromSheet();
}

function auth_SaveAccountsList(accounts) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("5_TaiKhoan");
    if (!sheet) {
      sheet = ss.insertSheet("5_TaiKhoan");
      sheet.appendRow(["Email", "Họ và tên", "Vai trò", "Phạm vi xem (Emails)", "Trạng thái", "Ghi chú"]);
      sheet.getRange("A1:F1").setFontWeight("bold").setBackground("#1a73e8").setFontColor("#ffffff");
      sheet.setFrozenRows(1);
    }

    if (sheet.getLastRow() > 1) {
      sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).clearContent();
    }

    if (Array.isArray(accounts) && accounts.length > 0) {
      var rows = accounts.map(function(acc) {
        return [
          String(acc.email || "").trim().toLowerCase(),
          String(acc.hoTen || "").trim(),
          String(acc.vaiTro || "THAM_PHAN").trim().toUpperCase(),
          String(acc.phamViRaw || "").trim(),
          String(acc.trangThai || "Hoạt động").trim(),
          String(acc.ghiChu || "").trim()
        ];
      }).filter(function(r) { return r[0] !== ""; });

      if (rows.length > 0) {
        sheet.getRange(2, 1, rows.length, 6).setValues(rows);
      }
    }

    CacheService.getScriptCache().remove("APP_ACCOUNTS_V10");
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Xác định danh tính, vai trò và phạm vi dữ liệu của tài khoản đang truy cập
 */
function auth_GetCurrentUserIdentity() {
  try {
    var activeEmail = "";
    var effectiveEmail = "";
    try { activeEmail = Session.getActiveUser().getEmail() || ""; } catch (e1) {}
    try { effectiveEmail = Session.getEffectiveUser().getEmail() || ""; } catch (e2) {}

    var config = getConfigFromSheet();
    var judgeEmail = (config["EMAIL_THAM_PHAN"] || effectiveEmail || "").trim().toLowerCase();
    var judgeName = config["TEN_THAM_PHAN"] || "";
    var courtName = config["TEN_TOA_AN"] || "Tòa án nhân dân";
    var hasGeminiKey = Boolean(config["GEMINI_API_KEY"] && config["GEMINI_API_KEY"].trim().length > 10);

    var accounts = auth_LoadAccountsFromSheet();
    var userEmail = activeEmail ? activeEmail.trim().toLowerCase() : "";
    var effectiveLower = effectiveEmail ? effectiveEmail.trim().toLowerCase() : "";
    var lookupEmail = userEmail || effectiveLower;

    // Bản đồ email -> họ tên Thẩm phán/Lãnh đạo từ 5_TaiKhoan
    var accountByEmail = {};
    var allUnitJudgeNames = [];
    accounts.forEach(function(acc) {
      if (acc.trangThai === "Khóa") return;
      accountByEmail[acc.email] = acc;
      if ((acc.vaiTro === "THAM_PHAN" || acc.vaiTro === "LANH_DAO") && acc.hoTen) {
        allUnitJudgeNames.push(acc.hoTen);
      }
    });

    // 1. Ưu tiên đối chiếu theo bảng 5_TaiKhoan
    var matchedAcc = lookupEmail ? accountByEmail[lookupEmail] : null;
    if (matchedAcc) {
      var vTro = matchedAcc.vaiTro;
      var isCap1 = (vTro === "LANH_DAO") || (matchedAcc.scopeEmails && matchedAcc.scopeEmails.length > 0 && vTro === "THAM_PHAN");
      var isOwner = (lookupEmail === judgeEmail || lookupEmail === effectiveLower);

      var allowedNames = [];
      if (vTro === "VAN_THU" || (vTro === "LANH_DAO" && (matchedAcc.scopeEmails.length === 0 || matchedAcc.scopeEmails.includes("*")))) {
        allowedNames = ["*"];
      } else if (matchedAcc.scopeEmails && matchedAcc.scopeEmails.length > 0) {
        if (matchedAcc.hoTen) allowedNames.push(matchedAcc.hoTen);
        matchedAcc.scopeEmails.forEach(function(em) {
          if (em === "*") {
            allowedNames = ["*"];
          } else if (accountByEmail[em] && accountByEmail[em].hoTen && !allowedNames.includes(accountByEmail[em].hoTen)) {
            allowedNames.push(accountByEmail[em].hoTen);
          }
        });
      } else if (matchedAcc.hoTen) {
        allowedNames = [matchedAcc.hoTen];
      }

      var roleUi = (vTro === "THU_KY") ? "CLERK" : ((vTro === "VAN_THU") ? "VAN_THU" : "JUDGE");
      var targetJudgeForClerk = judgeName;
      if (vTro === "THU_KY" && matchedAcc.scopeEmails.length > 0) {
        var firstBoss = accountByEmail[matchedAcc.scopeEmails[0]];
        if (firstBoss && firstBoss.hoTen) targetJudgeForClerk = firstBoss.hoTen;
      }

      return {
        success: true,
        email: matchedAcc.email,
        role: roleUi,
        rawRole: vTro,
        tier: isCap1 ? 1 : 2,
        roleTitle: vTro === "LANH_DAO" ? "Quản lý đơn vị" : (vTro === "THU_KY" ? "Thư ký Tòa án" : (vTro === "VAN_THU" ? "Văn thư" : "Thẩm phán")),
        displayName: matchedAcc.hoTen || judgeName || matchedAcc.email,
        judgeName: vTro === "THU_KY" ? targetJudgeForClerk : (matchedAcc.hoTen || judgeName),
        courtName: courtName,
        allowedJudgeNames: allowedNames,
        allUnitJudgeNames: allUnitJudgeNames,
        canViewUnit: isCap1 || vTro === "VAN_THU",
        hasAI: hasGeminiKey,
        canManageSettings: (vTro === "LANH_DAO" || isOwner),
        canManageAccounts: (vTro === "LANH_DAO" || isOwner),
        canDeleteCase: (vTro === "LANH_DAO" || vTro === "THAM_PHAN" || isOwner),
        canManageClerks: (vTro === "LANH_DAO" || isOwner)
      };
    }

    // 2. Chế độ cá nhân (5_TaiKhoan chưa thiết lập hoặc tài khoản chủ sở hữu)
    if (!userEmail || userEmail === judgeEmail || userEmail === effectiveLower) {
      var ownerName = judgeName || "";
      return {
        success: true,
        email: judgeEmail || effectiveLower,
        role: "JUDGE",
        rawRole: "THAM_PHAN",
        tier: 2,
        roleTitle: "Thẩm phán",
        displayName: ownerName,
        judgeName: ownerName,
        courtName: courtName,
        allowedJudgeNames: ownerName ? [ownerName] : [],
        allUnitJudgeNames: ownerName ? [ownerName] : [],
        canViewUnit: false,
        hasAI: hasGeminiKey,
        canManageSettings: true,
        canManageAccounts: true,
        canDeleteCase: true,
        canManageClerks: true
      };
    }

    // 3. Đối chiếu danh sách Thư ký trong 5_CaiDat
    var rawClerks = config["DS_THU_KY"];
    var clerks = [];
    try {
      clerks = typeof rawClerks === 'string' ? JSON.parse(rawClerks) : rawClerks;
    } catch (e3) { clerks = []; }

    var matchedClerk = Array.isArray(clerks) ? clerks.find(function(c) {
      return c.email && c.email.trim().toLowerCase() === userEmail;
    }) : null;

    if (matchedClerk) {
      return {
        success: true,
        email: userEmail,
        role: "CLERK",
        rawRole: "THU_KY",
        tier: 2,
        roleTitle: "Thư ký Tòa án",
        displayName: (matchedClerk.xh ? matchedClerk.xh + " " : "") + matchedClerk.ten,
        judgeName: judgeName,
        courtName: courtName,
        allowedJudgeNames: judgeName ? [judgeName] : [],
        allUnitJudgeNames: judgeName ? [judgeName] : [],
        canViewUnit: false,
        hasAI: hasGeminiKey,
        canManageSettings: false,
        canManageAccounts: false,
        canDeleteCase: false,
        canManageClerks: false
      };
    }

    // 4. Tài khoản ngoài phạm vi
    return {
      success: false,
      email: userEmail || "Chưa xác định",
      role: "UNAUTHORIZED",
      message: "Tài khoản Google (" + (userEmail || "ẩn danh") + ") chưa được phân quyền truy cập hệ thống."
    };

  } catch (e) {
    return { success: false, error: "Lỗi xác thực người dùng: " + e.message };
  }
}

/**
 * Kiểm tra một bản ghi (Vụ án / Đơn) có thuộc phạm vi được phép xem của người dùng hiện tại không
 */
function auth_IsRecordAllowed(recordJudgeName, identity, allowLegacyEmpty) {
  if (!identity || !identity.success) return false;
  var allowed = identity.allowedJudgeNames || [];
  if (allowed.includes("*")) return true;

  var recNorm = auth_NormalizeText(recordJudgeName);
  if (!recNorm || recNorm === "chua phan cong" || recNorm === "chua pc") {
    return Boolean(allowLegacyEmpty);
  }

  if (allowed.length === 0) return Boolean(allowLegacyEmpty);

  for (var i = 0; i < allowed.length; i++) {
    var targetNorm = auth_NormalizeText(allowed[i]);
    if (!targetNorm) continue;
    if (recNorm === targetNorm) return true;
    var rWords = recNorm.split(" ");
    var tWords = targetNorm.split(" ");
    if (rWords.length === 1 && recNorm.length >= 2 && recNorm === tWords[tWords.length - 1]) return true;
    if (rWords.length >= 2 && tWords.length >= 2 && (recNorm.includes(targetNorm) || targetNorm.includes(recNorm))) return true;
  }
  return false;
}

// =========================================================================
// 4. ĐỒNG BỘ QUYỀN TRUY CẬP GOOGLE DRIVE CHO THƯ KÝ & TÀI KHOẢN ĐƠN VỊ
// =========================================================================

function syncClerkPermissionsToDrive() {
  try {
    var config = getConfigFromSheet();
    var rawClerks = config["DS_THU_KY"];
    var clerks = [];
    try {
      clerks = typeof rawClerks === 'string' ? JSON.parse(rawClerks) : rawClerks;
    } catch (e) { clerks = []; }

    var validEmails = [];
    if (Array.isArray(clerks)) {
      clerks.forEach(function(c) {
        if (c.email && c.email.includes("@")) {
          var em = c.email.trim().toLowerCase();
          if (!validEmails.includes(em)) validEmails.push(em);
        }
      });
    }

    var accounts = auth_LoadAccountsFromSheet();
    accounts.forEach(function(acc) {
      if (acc.trangThai !== "Khóa" && acc.email && acc.email.includes("@")) {
        if (!validEmails.includes(acc.email)) validEmails.push(acc.email);
      }
    });

    var ownerEmail = "";
    try { ownerEmail = (Session.getEffectiveUser().getEmail() || "").trim().toLowerCase(); } catch (e0) {}
    validEmails = validEmails.filter(function(em) { return em !== ownerEmail; });

    if (validEmails.length === 0) {
      return { success: true, count: 0, message: "Chưa có email tài khoản nào cần chia sẻ quyền Drive." };
    }

    var folderKeys = ["ID_THUMUC_AN", "ID_THUMUC_DON", "ID_THUMUC_MAU", "ID_THUMUC_MAU_DON"];
    var sharedFolderCount = 0;

    folderKeys.forEach(function(fKey) {
      var folderId = extractFolderIdSafe(config[fKey]);
      if (folderId) {
        try {
          var folder = DriveApp.getFolderById(folderId);
          validEmails.forEach(function(email) {
            try {
              folder.addEditor(email);
              sharedFolderCount++;
            } catch (eShare) {
              console.warn("Lỗi chia sẻ thư mục " + folderId + " cho " + email + ": " + eShare.message);
            }
          });
        } catch (eF) {}
      }
    });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    validEmails.forEach(function(email) {
      try {
        ss.addEditor(email);
      } catch (eSS) {}
    });

    return {
      success: true,
      count: validEmails.length,
      sharedFolders: sharedFolderCount,
      message: "Đã chia sẻ quyền chỉnh sửa Drive và Cơ sở dữ liệu cho " + validEmails.length + " tài khoản."
    };

  } catch (e) {
    return { success: false, error: "Lỗi đồng bộ quyền tài khoản: " + e.message };
  }
}

function TOOL_DongBoQuyenThuKy() {
  var res = syncClerkPermissionsToDrive();
  var ui = SpreadsheetApp.getUi();
  if (res.success) {
    ui.alert("HOÀN TẤT PHÂN QUYỀN", res.message, ui.ButtonSet.OK);
  } else {
    ui.alert("LỖI PHÂN QUYỀN", res.error, ui.ButtonSet.OK);
  }
}

// =========================================================================
// 5. NHÂN BẢN CÂY THƯ MỤC & TẨY TRẮNG DỮ LIỆU CHUYỂN GIAO
// =========================================================================

function setup_AutoCreateFoldersAndCloneTemplates() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    var config = getConfigFromSheet();
    var currentEmail = Session.getEffectiveUser().getEmail() || "";
    var judgeName = config["TEN_THAM_PHAN"] || "Cá nhân";
    var courtName = config["TEN_TOA_AN"] || "Tòa án nhân dân";

    var rootFolderName = "HỒ SƠ ÁN & ĐƠN - " + courtName.toUpperCase() + " - " + judgeName.toUpperCase();
    var rootFolder = DriveApp.createFolder(rootFolderName);

    var folderAn = rootFolder.createFolder("01_HỒ SƠ VỤ ÁN");
    var folderDon = rootFolder.createFolder("02_HỒ SƠ ĐƠN KHỞI KIỆN");
    var folderMauAn = rootFolder.createFolder("03_KHO BIỂU MẪU ÁN");
    var folderMauDon = rootFolder.createFolder("04_KHO BIỂU MẪU ĐƠN");

    var copiedAnCount = 0;
    var copiedDonCount = 0;

    var srcMauAnId = extractFolderIdSafe(config["ID_THUMUC_MAU"]) || extractFolderIdSafe(APP_CONFIG.MASTER_VAULT_AN_ID);
    if (srcMauAnId) {
      try {
        var srcFolderAn = DriveApp.getFolderById(srcMauAnId);
        var filesAn = srcFolderAn.getFiles();
        while (filesAn.hasNext()) {
          var fA = filesAn.next();
          var fNameA = fA.getName();
          if (fNameA.startsWith("~$") || fNameA.startsWith("[TEMP]")) continue;
          fA.makeCopy(fNameA, folderMauAn);
          copiedAnCount++;
        }
      } catch (eCopyAn) {}
    }

    var srcMauDonId = extractFolderIdSafe(config["ID_THUMUC_MAU_DON"]) || extractFolderIdSafe(APP_CONFIG.MASTER_VAULT_DON_ID);
    if (srcMauDonId) {
      try {
        var srcFolderDon = DriveApp.getFolderById(srcMauDonId);
        var filesDon = srcFolderDon.getFiles();
        while (filesDon.hasNext()) {
          var fD = filesDon.next();
          var fNameD = fD.getName();
          if (fNameD.startsWith("~$") || fNameD.startsWith("[TEMP]")) continue;
          fD.makeCopy(fNameD, folderMauDon);
          copiedDonCount++;
        }
      } catch (eCopyDon) {}
    }

    var newSettings = {
      "EMAIL_THAM_PHAN": currentEmail,
      "ID_THUMUC_AN": folderAn.getId(),
      "ID_THUMUC_DON": folderDon.getId(),
      "ID_THUMUC_MAU": folderMauAn.getId(),
      "ID_THUMUC_MAU_DON": folderMauDon.getId()
    };
    updateConfigInSheet(newSettings);
    syncClerkPermissionsToDrive();

    return {
      success: true,
      rootUrl: rootFolder.getUrl(),
      copiedAn: copiedAnCount,
      copiedDon: copiedDonCount,
      message: "Đã khởi tạo cây thư mục trên Drive:\n" +
               "- 01_HỒ SƠ VỤ ÁN\n" +
               "- 02_HỒ SƠ ĐƠN KHỞI KIỆN\n" +
               "- 03_KHO BIỂU MẪU ÁN (Đã sao chép " + copiedAnCount + " mẫu)\n" +
               "- 04_KHO BIỂU MẪU ĐƠN (Đã sao chép " + copiedDonCount + " mẫu)"
    };

  } catch (e) {
    return { success: false, error: e.message };
  } finally {
    lock.releaseLock();
  }
}

function TOOL_TuDongTaoCayThuMucVaNhanBanMau() {
  var ui = SpreadsheetApp.getUi();
  var confirm = ui.alert(
    "KHỞI TẠO CÂY THƯ MỤC DRIVE",
    "Hệ thống sẽ tạo thư mục gốc mới trên Google Drive và sao chép biểu mẫu từ kho mẫu hiện tại sang.\n\nTiếp tục?",
    ui.ButtonSet.YES_NO
  );

  if (confirm !== ui.Button.YES) return;

  var res = setup_AutoCreateFoldersAndCloneTemplates();
  if (res.success) {
    ui.alert("THIẾT LẬP HOÀN TẤT", res.message, ui.ButtonSet.OK);
  } else {
    ui.alert("LỖI KHỞI TẠO", res.error, ui.ButtonSet.OK);
  }
}

function setup_ResetToFactorySettings() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    var sheetsToClear = [
      "0_SoNhanDon",
      "0_DuongSuDon",
      "1_SoThuLy",
      "2_DuongSu",
      "3_LichTrinh",
      "4_NhatKy",
      "5_TaiKhoan"
    ];

    sheetsToClear.forEach(function(sName) {
      var sheet = ss.getSheetByName(sName);
      if (sheet && sheet.getLastRow() > 1) {
        sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).clearContent();
      }
    });

    var sheetConfig = ss.getSheetByName("5_CaiDat");
    if (sheetConfig && sheetConfig.getLastRow() > 1) {
      var resetSettings = {
        "TEN_THAM_PHAN": "",
        "EMAIL_THAM_PHAN": "",
        "CHUC_VU": "Thẩm phán",
        "CO_QUAN_THADS": "",
        "GEMINI_API_KEY": "",
        "ID_EXCEL_DON": "",
        "ID_THUMUC_AN": "",
        "ID_THUMUC_DON": "",
        "ID_THUMUC_MAU": "",
        "ID_THUMUC_MAU_DON": "",
        "DS_THU_KY": JSON.stringify([])
      };
      updateConfigInSheet(resetSettings);
    }

    CacheService.getScriptCache().remove("APP_CONFIG_V80");
    CacheService.getScriptCache().remove("APP_ACCOUNTS_V10");
    CacheService.getScriptCache().remove("APP_AI_MODEL_TIERS");

    return {
      success: true,
      message: "Đã xóa sạch dữ liệu hồ sơ, tài khoản và cấu hình cá nhân để sẵn sàng chuyển giao."
    };

  } catch (e) {
    return { success: false, error: e.message };
  } finally {
    lock.releaseLock();
  }
}

function TOOL_TayTrangDuLieuChuyenGiao() {
  var ui = SpreadsheetApp.getUi();
  var confirm = ui.alert(
    "XÁC NHẬN TẨY TRẮNG DỮ LIỆU CHUYỂN GIAO",
    "Toàn bộ hồ sơ Án, Đơn, Đương sự, Lịch công tác, Tài khoản và API Key cá nhân trong bảng tính này sẽ bị XÓA SẠCH HOÀN TOÀN.\n\nTiếp tục?",
    ui.ButtonSet.YES_NO
  );

  if (confirm !== ui.Button.YES) return;

  var res = setup_ResetToFactorySettings();
  if (res.success) {
    ui.alert("HOÀN TẤT", res.message, ui.ButtonSet.OK);
  } else {
    ui.alert("LỖI", res.error, ui.ButtonSet.OK);
  }
}

// =========================================================================
// 6. TIỆN ÍCH QUẢN TRỊ BIỂU MẪU & PLACEHOLDER
// =========================================================================

function backend_SyncPlaceholdersToSheet() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("6_Placeholder");
  if (!sheet) return;
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).clearContent();

  var list = (typeof backend_GetAllPlaceholders === 'function') ? backend_GetAllPlaceholders() : [];
  if (!list || list.length === 0) return;
  var rows = list.map(function(item, i) {
    return [i + 1, item.name, item.description, "Sao chép và dán vào tệp Word / Google Docs"];
  });
  sheet.getRange(2, 1, rows.length, 4).setValues(rows);
}

function api_GetTemplateSettings() {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("7_BieuMau");
    if (!sheet) return [];
    var data = sheet.getDataRange().getValues();
    var list = [];
    for (var i = 1; i < data.length; i++) {
      if (data[i][0]) {
        list.push({
          name: data[i][0].toString().toLowerCase().trim(),
          requireTime: data[i][1] === true,
          requireLocation: data[i][2] === true
        });
      }
    }
    return list;
  } catch (e) { return []; }
}

function extractFolderIdSafe(input) {
  if (!input) return "";
  var str = input.toString().trim();
  if (str.includes("id=")) return str.split("id=")[1].split("&")[0];
  if (str.includes("folders/")) return str.split("folders/")[1].split("?")[0].split("/")[0];
  return str;
}

function TOOL_XuatChuanToanBo64MauAnRaText() {
  var config = getConfigFromSheet();
  var folderId = extractFolderIdSafe(config["ID_THUMUC_MAU"]);
  if (!folderId) {
    Logger.log("CHƯA CẤU HÌNH ID_THUMUC_MAU TRONG CÀI ĐẶT.");
    return;
  }

  var folder = DriveApp.getFolderById(folderId);
  var files = folder.getFiles();
  var blobs = [];
  var fileCount = 0;

  while (files.hasNext()) {
    var f = files.next();
    var fName = f.getName();
    var mime = f.getMimeType();

    if (fName.startsWith("~$") || fName.toLowerCase().includes("placeholder") || fName.startsWith("[TEMP]")) continue;

    var text = "";
    if (mime === MimeType.GOOGLE_DOCS) {
      try {
        var doc = DocumentApp.openById(f.getId());
        text = doc.getBody().getText();
        if (doc.getHeader()) text = doc.getHeader().getText() + "\n" + text;
        if (doc.getFooter()) text = text + "\n" + doc.getFooter().getText();
      } catch (e) { text = "Lỗi đọc Docs: " + e.message; }
    } else if (fName.endsWith('.docx') || fName.endsWith('.doc')) {
      try {
        var tempFile = Drive.Files.create({ name: "[TEMP] " + fName, mimeType: MimeType.GOOGLE_DOCS }, f.getBlob());
        var tempDoc = DocumentApp.openById(tempFile.id);
        text = tempDoc.getBody().getText();
        Drive.Files.remove(tempFile.id);
      } catch (e) { text = "Lỗi chuyển đổi Word: " + e.message; }
    } else {
      continue;
    }

    var cleanName = fName.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_\.\-\s]/g, "");
    blobs.push(Utilities.newBlob(text, "text/plain", cleanName + ".md"));
    fileCount++;
  }

  var zip = Utilities.zip(blobs, "Kho_Bieu_Mau_Thuc_Te.zip");
  var zipFile = folder.createFile(zip);
  Logger.log("Đã xuất " + fileCount + " biểu mẫu: " + zipFile.getUrl());
}