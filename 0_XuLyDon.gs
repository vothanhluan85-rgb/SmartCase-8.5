/**
 * =========================================================================
 * HỆ THỐNG HỖ TRỢ GIẢI QUYẾT ÁN
 * TỆP: 0_XuLyDon.gs — Xử lý Sổ nhận đơn, Đồng bộ Excel động & Phân quyền
 * =========================================================================
 */

var DON_CONFIG = {
  START_DATE_TS: 0
};

// =========================================================================
// 1. TIỆN ÍCH SUY LUẬN DANH XƯNG & QUÉT TIÊU ĐỀ CỘT ĐỘNG EXCEL
// =========================================================================

function don_detectHonorific(name, currentXh) {
  var xh = String(currentXh || "").trim();
  if (xh === "Ông" || xh === "Bà" || xh === "Anh" || xh === "Chị") return xh;
  if (xh === "Tổ chức" || xh === "Pháp nhân" || xh === "Công ty") return "Tổ chức";

  var nLower = String(name || "").toLowerCase().trim();
  if (!nLower) return "Ông/Bà";

  if (nLower.includes(" thị ") || nLower.startsWith("thị ") || nLower.includes("thị") ||
      nLower.includes("thúy") || nLower.includes("thuy") || nLower.includes("trang") ||
      nLower.includes("nhị") || nLower.includes("hằng") || nLower.includes("nga") ||
      nLower.includes("hoa") || nLower.includes("hương") || nLower.includes("lan") ||
      nLower.includes("mai") || nLower.includes("cúc") || nLower.includes("ngọc") ||
      nLower.includes("liên") || nLower.includes("loan") || nLower.includes("phượng") ||
      nLower.includes("duyên") || nLower.includes("thảo") || nLower.includes("phương")) {
    return "Bà";
  }

  if (nLower.includes(" văn ") || nLower.startsWith("văn ") || nLower.includes("văn") ||
      nLower.includes("hùng") || nLower.includes("thắng") || nLower.includes("thân") ||
      nLower.includes("dũng") || nLower.includes("tuấn") || nLower.includes("minh") ||
      nLower.includes("cường") || nLower.includes("hoàng") || nLower.includes("long") ||
      nLower.includes("trọng") || nLower.includes("đức") || nLower.includes("hải") ||
      nLower.includes("quân") || nLower.includes("kiên") || nLower.includes("khang")) {
    return "Ông";
  }

  return "Ông/Bà";
}

function don_normHeader(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function don_detectExcelColumnMap(sData) {
  var map = {
    headerEndRow: 0,
    colSoDon: -1,
    colNgayNhan: -1,
    colNguoiNop: -1,
    colNoiDung: -1,
    colThamPhan: -1,
    categoryCols: []
  };

  if (!sData || sData.length === 0) return map;

  var scanLimit = Math.min(sData.length, 5);
  var headerStartRow = -1;

  for (var r = 0; r < scanLimit; r++) {
    var rowStr = sData[r].map(function(c) { return don_normHeader(c); }).join(" | ");
    if (
      (rowStr.includes("noi dung") || rowStr.includes("nguoi gui") || rowStr.includes("nguoi nop") || rowStr.includes("tham phan")) &&
      (rowStr.includes("ngay") || rowStr.includes("so") || rowStr.includes("stt"))
    ) {
      headerStartRow = r;
      break;
    }
  }

  if (headerStartRow === -1) {
    // Fallback an toàn nếu sheet không có dòng tiêu đề rõ ràng
    map.headerEndRow = 0;
    map.colSoDon = 0;
    map.colNgayNhan = 1;
    map.colNguoiNop = 3;
    map.colNoiDung = 4;
    map.colThamPhan = 13; // Cột N
    return map;
  }

  // Hỗ trợ tiêu đề gộp 2 dòng liên tiếp (VD: dòng trên "Loại án", dòng dưới "HS | DS | HNGĐ...")
  var nextRowIsSub = false;
  if (headerStartRow + 1 < sData.length) {
    var nextJoined = sData[headerStartRow + 1].map(function(c) { return don_normHeader(c); }).join(" ");
    if (/\b(hs|ds|hngd|kdtm|ld|hc|tha|khac|vds|hgdt)\b/.test(nextJoined)) {
      nextRowIsSub = true;
    }
  }
  map.headerEndRow = nextRowIsSub ? (headerStartRow + 1) : headerStartRow;

  var maxCols = Math.max(
    sData[headerStartRow].length,
    nextRowIsSub ? sData[headerStartRow + 1].length : 0
  );

  for (var c = 0; c < maxCols; c++) {
    var h1 = don_normHeader(sData[headerStartRow][c]);
    var h2 = nextRowIsSub ? don_normHeader(sData[headerStartRow + 1][c]) : "";
    var h = (h2 || h1).trim();
    var hBoth = (h1 + " " + h2).trim();

    if (!h && !hBoth) continue;

    // 1. Cột hành chính
    if (hBoth.includes("so don")) { map.colSoDon = c; continue; }
    if (map.colSoDon === -1 && (h === "so" || h === "stt" || hBoth.includes("so thu tu"))) { map.colSoDon = c; continue; }
    if (map.colNgayNhan === -1 && (hBoth.includes("ngay nhan") || hBoth.includes("ngay nop") || h === "ngay")) { map.colNgayNhan = c; continue; }
    if (map.colNguoiNop === -1 && (hBoth.includes("nguoi gui") || hBoth.includes("nguoi nop") || hBoth.includes("nguoi khoi kien"))) { map.colNguoiNop = c; continue; }
    if (map.colNoiDung === -1 && (hBoth.includes("noi dung") || hBoth.includes("trich yeu"))) { map.colNoiDung = c; continue; }
    if (hBoth.includes("tham phan")) { map.colThamPhan = c; continue; }

    // 2. Cột phân loại án / đơn
    if (h === "hs" || hBoth.includes("hinh su")) {
      map.categoryCols.push({ idx: c, label: "1. Hình sự", isOtherCol: false });
    } else if (h === "ds" || hBoth.includes("dan su")) {
      map.categoryCols.push({ idx: c, label: "2. Dân sự", isOtherCol: false });
    } else if (h === "hngd" || hBoth.includes("hon nhan")) {
      map.categoryCols.push({ idx: c, label: "3. Hôn nhân", isOtherCol: false });
    } else if (h === "kdtm" || hBoth.includes("kinh doanh")) {
      map.categoryCols.push({ idx: c, label: "4. Kinh doanh", isOtherCol: false });
    } else if (h === "ld" || hBoth.includes("lao dong")) {
      map.categoryCols.push({ idx: c, label: "5. Lao động", isOtherCol: false });
    } else if (h === "hc" || hBoth.includes("hanh chinh")) {
      map.categoryCols.push({ idx: c, label: "6. Hành chính", isOtherCol: false });
    } else if (h === "vds" || hBoth.includes("viec dan su")) {
      map.categoryCols.push({ idx: c, label: "7. Việc dân sự", isOtherCol: false });
    } else if (h === "hgdt" || hBoth.includes("hoa giai") || hBoth.includes("doi thoai")) {
      map.categoryCols.push({ idx: c, label: "8. Hòa giải đối thoại", isOtherCol: false });
    } else if (h === "tha" || hBoth.includes("thi hanh an") || h === "khac" || hBoth.includes("don khac") || hBoth.includes("to tung khac")) {
      map.categoryCols.push({ idx: c, label: "Đơn tố tụng khác", isOtherCol: true });
    }
  }

  if (map.colSoDon === -1) map.colSoDon = 0;
  if (map.colNgayNhan === -1) map.colNgayNhan = 1;
  if (map.colNguoiNop === -1) map.colNguoiNop = 3;
  if (map.colNoiDung === -1) map.colNoiDung = 4;
  if (map.colThamPhan === -1) map.colThamPhan = 13;

  return map;
}

// =========================================================================
// 2. TRUY VẤN TỔNG HỢP DỮ LIỆU ĐƠN (CÓ LỌC PHẠM VI PHÂN QUYỀN)
// =========================================================================

function logic_LayDanhSachDon(clientStartTs, clientEndTs) {
  try {
    var identity = (typeof auth_GetCurrentUserIdentity === 'function') ? auth_GetCurrentUserIdentity() : null;
    if (identity && identity.role === "UNAUTHORIZED") {
      return { error: identity.message || "Tài khoản chưa được phân quyền." };
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");
    var sheetDS = ss.getSheetByName("0_DuongSuDon");

    if (!sheetDon || sheetDon.getLastRow() < 2) return [];

    var startLimit = clientStartTs ? parseInt(clientStartTs, 10) : 0;
    var endLimit = clientEndTs ? parseInt(clientEndTs, 10) : Infinity;

    var dataDon = sheetDon.getDataRange().getValues();
    var dataDS = sheetDS && sheetDS.getLastRow() > 1 ? sheetDS.getDataRange().getValues() : [];

    var dsMap = {};
    for (var i = 1; i < dataDS.length; i++) {
      var idDon = String(dataDS[i][0] || "").trim();
      if (!idDon) continue;
      if (!dsMap[idDon]) dsMap[idDon] = { nkk: [], nbk: [], detail: [] };

      var tuCach = String(dataDS[i][1] || "").toLowerCase();
      var ten = String(dataDS[i][3] || "").trim();
      var rawXh = String(dataDS[i][2] || "").trim();
      var xhChuan = don_detectHonorific(ten, rawXh);

      if (tuCach.includes('khởi kiện') || tuCach.includes('yêu cầu') || tuCach.includes('bị hại') || tuCach.includes('nguyên đơn')) {
        if (!tuCach.includes('bị yêu cầu')) dsMap[idDon].nkk.push(ten);
        else dsMap[idDon].nbk.push(ten);
      } else if (tuCach.includes('bị kiện') || tuCach.includes('bị cáo') || tuCach.includes('bị yêu cầu') || tuCach.includes('bị đơn')) {
        dsMap[idDon].nbk.push(ten);
      }

      dsMap[idDon].detail.push({
        tuCach: String(dataDS[i][1] || "Người khởi kiện"),
        xungHo: xhChuan,
        hoTen: ten,
        namSinh: String(dataDS[i][4] || "").replace(/^'/, ""),
        diaChi: String(dataDS[i][5] || ""),
        sdt: String(dataDS[i][6] || "").replace(/^'/, ""),
        cccd: String(dataDS[i][7] || "").replace(/^'/, ""),
        daiDien: String(dataDS[i][8] || "")
      });
    }

    var shouldFilterScope = Boolean(
      identity &&
      identity.success &&
      typeof auth_IsRecordAllowed === 'function' &&
      identity.allowedJudgeNames &&
      identity.allowedJudgeNames.length > 0 &&
      !identity.allowedJudgeNames.includes("*")
    );

    var result = [];
    for (var j = dataDon.length - 1; j >= 1; j--) {
      var id = String(dataDon[j][0] || "").trim();
      if (!id) continue;

      var rowThamPhan = String(dataDon[j][7] || "Chưa phân công").trim();
      if (shouldFilterScope && !auth_IsRecordAllowed(rowThamPhan, identity, false)) {
        continue;
      }

      var pDate = dataDon[j][2];
      var rawTime = (pDate instanceof Date) ? pDate.getTime() : (LibDate.parse(pDate) ? LibDate.parse(pDate).getTime() : 0);

      if (startLimit > 0 && rawTime > 0 && rawTime < startLimit) continue;
      if (endLimit !== Infinity && rawTime > 0 && rawTime > endLimit) continue;

      var dsInfo = dsMap[id] || { nkk: [], nbk: [], detail: [] };
      var ngayVn = "";
      if (pDate instanceof Date) {
        ngayVn = ("0" + pDate.getDate()).slice(-2) + "/" + ("0" + (pDate.getMonth() + 1)).slice(-2) + "/" + pDate.getFullYear();
      } else if (pDate) {
        ngayVn = LibDate.fmt(pDate, 'VN');
      }

      result.push({
        id: id,
        soDon: String(dataDon[j][1] || ""),
        ngayNhan: ngayVn,
        rawDate: rawTime,
        loaiAn: String(dataDon[j][3] || "2. Dân sự"),
        quanHe: String(dataDon[j][4] || ""),
        giaTri: String(dataDon[j][5] || ""),
        huongXuLy: String(dataDon[j][6] || "Chưa xử lý"),
        thamPhan: rowThamPhan,
        tamUng: String(dataDon[j][8] || ""),
        trangThai: String(dataDon[j][9] || "Chưa xử lý"),
        ghiChu: String(dataDon[j][10] || ""),
        nguoiKhoiKien: dsInfo.nkk.join(', '),
        nguoiBiKien: dsInfo.nbk.join(', '),
        chiTietDuongSu: dsInfo.detail
      });
    }

    return result;
  } catch (e) {
    return { error: e.toString() };
  }
}

function api_LayDanhSachDon(clientStartTs, clientEndTs) {
  return logic_LayDanhSachDon(clientStartTs, clientEndTs);
}

// =========================================================================
// 3. RÚT TRÍCH ĐƠN SANG THỤ LÝ
// =========================================================================

function logic_RutTrichThongTinDon(soDon) {
  if (!soDon) return { error: "Vui lòng cung cấp số đơn cần rút trích." };
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");
    var sheetDS = ss.getSheetByName("0_DuongSuDon");
    if (!sheetDon) return { error: "Không tìm thấy Sổ nhận đơn (0_SoNhanDon)." };

    var searchRaw = String(soDon).trim().toLowerCase();
    var cleanSearchNo = searchRaw.split('/')[0].trim();

    var dataDon = sheetDon.getDataRange().getValues();
    var foundRow = null;

    for (var i = 1; i < dataDon.length; i++) {
      var currentSoDon = String(dataDon[i][1] || "").trim().toLowerCase();
      var cleanCurrentNo = currentSoDon.split('/')[0].trim();

      if (cleanCurrentNo === cleanSearchNo || currentSoDon === searchRaw || currentSoDon.startsWith(cleanSearchNo + "/")) {
        foundRow = dataDon[i];
        break;
      }
    }

    if (!foundRow) return { error: "Không tìm thấy đơn có số \"" + soDon + "\" trong Sổ nhận đơn." };

    var idDon = String(foundRow[0] || "").trim();
    var loaiAn = String(foundRow[3] || "2. Dân sự");
    var quanHe = String(foundRow[4] || "");
    var giaTri = String(foundRow[5] || "");
    var tamUng = String(foundRow[8] || "");
    var ghiChu = String(foundRow[10] || "");

    var isThuanTinhLyHon = loaiAn.includes("Hôn nhân") && (quanHe.toLowerCase().includes("thuận tình") || quanHe.toLowerCase().includes("thuan tinh"));

    var dataDS = sheetDS && sheetDS.getLastRow() > 1 ? sheetDS.getDataRange().getValues() : [];
    var transformedDS = [];

    for (var j = 1; j < dataDS.length; j++) {
      if (String(dataDS[j][0] || "").trim() === idDon) {
        var rawTuCach = String(dataDS[j][1] || "").trim();
        var tLower = rawTuCach.toLowerCase();
        var newTuCach = "Nguyên đơn";
        var rawName = String(dataDS[j][3] || "").trim();
        var rawXh = String(dataDS[j][2] || "").trim();

        if (isThuanTinhLyHon) {
          newTuCach = tLower.includes("liên quan") ? "Người có quyền lợi, nghĩa vụ liên quan" : "Người yêu cầu";
        } else if (loaiAn.includes("Hành chính")) {
          if (tLower.includes("khởi kiện") || tLower.includes("nguyên đơn") || tLower.includes("yêu cầu")) newTuCach = "Người khởi kiện";
          else if (tLower.includes("bị kiện") || tLower.includes("bị đơn")) newTuCach = "Người bị kiện";
          else newTuCach = "Người có quyền lợi, nghĩa vụ liên quan";
        } else if (loaiAn.includes("Hình sự")) {
          if (tLower.includes("khởi kiện") || tLower.includes("bị hại") || tLower.includes("tố giác")) newTuCach = "Người bị hại";
          else if (tLower.includes("bị kiện") || tLower.includes("bị cáo")) newTuCach = "Bị cáo";
          else newTuCach = "Người có quyền lợi, nghĩa vụ liên quan";
        } else if (loaiAn.includes("Hòa giải") || loaiAn.includes("Việc")) {
          if (tLower.includes("khởi kiện") || tLower.includes("yêu cầu") || tLower.includes("nguyên đơn")) newTuCach = "Người yêu cầu";
          else if (tLower.includes("bị kiện") || tLower.includes("bị yêu cầu") || tLower.includes("bị đơn")) newTuCach = "Người bị yêu cầu";
          else newTuCach = "Người có quyền lợi, nghĩa vụ liên quan";
        } else {
          if (tLower.includes("khởi kiện") || tLower.includes("yêu cầu") || tLower.includes("nguyên đơn")) newTuCach = "Nguyên đơn";
          else if (tLower.includes("bị kiện") || tLower.includes("bị đơn")) newTuCach = "Bị đơn";
          else newTuCach = "Người có quyền lợi, nghĩa vụ liên quan";
        }

        transformedDS.push({
          tuCach: newTuCach,
          xungHo: don_detectHonorific(rawName, rawXh),
          hoTen: toTitleCase(cleanHonorificFromName(rawName)),
          namSinh: String(dataDS[j][4] || "").replace(/^'/, "").trim(),
          diaChi: String(dataDS[j][5] || "").trim(),
          sdt: String(dataDS[j][6] || "").replace(/^'/, "").trim(),
          cccd: String(dataDS[j][7] || "").replace(/^'/, "").trim(),
          daiDien: String(dataDS[j][8] || "").trim()
        });
      }
    }

    return {
      success: true,
      idDon: idDon,
      info: {
        soDon: String(foundRow[1] || ""),
        ngayNhan: LibDate.fmt(foundRow[2], 'VN'),
        loaiAn: loaiAn,
        quanHe: quanHe,
        giaTri: giaTri,
        tamUng: tamUng,
        ghiChu: ghiChu
      },
      ds: transformedDS
    };
  } catch (e) {
    return { error: "Lỗi rút trích đơn: " + e.toString() };
  }
}

function api_RutTrichThongTinDon(soDon) {
  return logic_RutTrichThongTinDon(soDon);
}

// =========================================================================
// 4. ĐỒNG BỘ EXCEL AN TOÀN (INSERT-ONLY · QUÉT CỘT ĐỘNG · CỘT N THẨM PHÁN)
// =========================================================================

function logic_DongBoDonTuExcel() {
  var tempFileId = null;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};
    var excelId = extractFolderId(config["ID_EXCEL_DON"]);
    if (!excelId) throw new Error("Chưa cấu hình ID File Excel Sổ đơn gốc trong Cài đặt.");

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");
    var sheetDS = ss.getSheetByName("0_DuongSuDon");
    if (!sheetDon) throw new Error("Không tìm thấy bảng 0_SoNhanDon.");

    var currentDonData = sheetDon.getDataRange().getValues();
    var existingSoDonSet = new Set();

    for (var i = 1; i < currentDonData.length; i++) {
      var rawSo = String(currentDonData[i][1] || "").trim().toLowerCase();
      if (rawSo) {
        var cleanNo = rawSo.split('/')[0].trim();
        existingSoDonSet.add(cleanNo);
        existingSoDonSet.add(rawSo);
      }
    }

    var excelFile = DriveApp.getFileById(excelId);
    var newFile = Drive.Files.create({ name: "[TEMP] " + excelFile.getName(), mimeType: MimeType.GOOGLE_SHEETS }, excelFile.getBlob());
    tempFileId = newFile.id;
    var sourceSS = SpreadsheetApp.openById(tempFileId);
    var allSheets = sourceSS.getSheets();

    var today = new Date();
    today.setHours(23, 59, 59, 999);
    var oct2026Ts = new Date(2026, 9, 1).getTime();

    var newDonRows = [];
    var newDSRows = [];
    var addedCount = 0;

    allSheets.forEach(function(sSheet) {
      var sheetName = sSheet.getName().trim();
      var isTargetSheet = (sheetName === "1.7.25" || sheetName.startsWith("Năm ") || /\b202[6-9]\b/.test(sheetName));
      if (!isTargetSheet) return;

      var sData = sSheet.getDataRange().getValues();
      if (sData.length < 2) return;

      var colMap = don_detectExcelColumnMap(sData);
      var lastKnownSoDon = "";
      var lastKnownNgayNhan = null;

      for (var j = colMap.headerEndRow + 1; j < sData.length; j++) {
        var row = sData[j];
        var checkHeader = String(row[colMap.colSoDon] || "").toLowerCase().trim();
        if (checkHeader.includes("stt") || checkHeader === "số" || checkHeader.includes("số đơn")) continue;

        var rawSoDon = String(row[colMap.colSoDon] || "").trim();
        var rawNgay = row[colMap.colNgayNhan];
        var rawNguoiNop = String(row[colMap.colNguoiNop] || "").trim();
        var rawNoiDung = String(row[colMap.colNoiDung] || "").trim();

        if (!rawSoDon && !rawNguoiNop) continue;

        if (!rawSoDon) rawSoDon = lastKnownSoDon; else lastKnownSoDon = rawSoDon;
        var ngayObj = LibDate.parse(rawNgay);
        if (!rawNgay || !ngayObj || isNaN(ngayObj.getTime())) ngayObj = lastKnownNgayNhan;
        else lastKnownNgayNhan = ngayObj;

        if (!rawSoDon || !ngayObj || isNaN(ngayObj.getTime())) continue;
        if (ngayObj > today) ngayObj = new Date();
        if (!rawNguoiNop) continue;

        var cleanCheckNo = rawSoDon.split('/')[0].trim().toLowerCase();
        if (existingSoDonSet.has(cleanCheckNo) || existingSoDonSet.has(rawSoDon.toLowerCase())) {
          continue;
        }

        existingSoDonSet.add(cleanCheckNo);
        existingSoDonSet.add(rawSoDon.toLowerCase());

        // Phân loại loại án/đơn theo tiêu đề cột động + quy tắc mới (cột K/L/THA/KHÁC & đơn bổ sung)
        var phanLoaiExcel = "";
        var noiDungLower = rawNoiDung.toLowerCase();
        var isDonBoSung = noiDungLower.includes("đơn khởi kiện bổ sung") || noiDungLower.includes("khởi kiện bổ sung") || noiDungLower.includes("bổ sung đơn");

        if (colMap.categoryCols.length > 0) {
          for (var cIdx = 0; cIdx < colMap.categoryCols.length; cIdx++) {
            var cat = colMap.categoryCols[cIdx];
            var cellVal = String(row[cat.idx] || "").trim();
            if (cellVal !== "") {
              if (cat.isOtherCol) {
                phanLoaiExcel = (cat.idx === 11 && isDonBoSung) ? "Đơn khởi kiện bổ sung" : "Đơn tố tụng khác";
              } else {
                phanLoaiExcel = cat.label;
              }
              break;
            }
          }
        } else {
          // Fallback vị trí khi sheet không có tiêu đề loại án
          var isPostOct2026 = (ngayObj.getTime() >= oct2026Ts);
          if (String(row[5] || "").trim() !== "") phanLoaiExcel = "1. Hình sự";
          else if (String(row[6] || "").trim() !== "") phanLoaiExcel = "2. Dân sự";
          else if (String(row[7] || "").trim() !== "") phanLoaiExcel = "3. Hôn nhân";
          else if (String(row[8] || "").trim() !== "") phanLoaiExcel = "4. Kinh doanh";
          else if (String(row[9] || "").trim() !== "") phanLoaiExcel = "5. Lao động";
          else if (String(row[10] || "").trim() !== "") {
            phanLoaiExcel = isPostOct2026 ? "Đơn tố tụng khác" : "6. Hành chính";
          } else if (String(row[11] || "").trim() !== "") {
            phanLoaiExcel = isPostOct2026 ? (isDonBoSung ? "Đơn khởi kiện bổ sung" : "Đơn tố tụng khác") : "7. Việc dân sự";
          } else if (String(row[12] || "").trim() !== "") {
            phanLoaiExcel = isPostOct2026 ? "Đơn tố tụng khác" : "8. Hòa giải đối thoại";
          }
        }

        if (!phanLoaiExcel) phanLoaiExcel = "2. Dân sự";

        var quanHe = rawNoiDung;
        var lines0 = rawNoiDung.split('\n').map(function(p) { return p.trim(); }).filter(function(p) { return p; });
        if (lines0.length > 0) quanHe = lines0[0];
        if (quanHe.length > 200) quanHe = quanHe.substring(0, 197) + "...";

        // Lấy Thẩm phán thực tế từ cột THẨM PHÁN ĐƯỢC PHÂN CÔNG (mặc định cột N - index 13), không gán tự động theo thứ
        var rawTP = (colMap.colThamPhan >= 0 && row.length > colMap.colThamPhan)
          ? String(row[colMap.colThamPhan] || "").trim()
          : "";
        var thamPhanAuto = rawTP ? toTitleCase(cleanHonorificFromName(rawTP)) : "Chưa phân công";

        var idDonMoi = generateId("DON");

        newDonRows.push([
          idDonMoi, rawSoDon, ngayObj, phanLoaiExcel, quanHe, "", "Chưa xử lý", thamPhanAuto, "", "Chưa xử lý", "Đồng bộ từ Sổ gốc"
        ]);

        var parts = rawNguoiNop.split(/,?\s*\n\s*,?|,\s*/).map(function(p) { return p.trim(); }).filter(function(p) { return p; });
        var tenNKK = parts[0] || "Chưa rõ";
        if (tenNKK && tenNKK !== "Chưa rõ" && !tenNKK.includes("GMT")) {
          var cleanTenNKK = toTitleCase(cleanHonorificFromName(tenNKK));
          newDSRows.push([
            idDonMoi, "Người khởi kiện", don_detectHonorific(cleanTenNKK, "Ông/Bà"), cleanTenNKK, "", parts.slice(1).join(', '), "", "", ""
          ]);
        }

        var tenNBK = "";
        var lines = rawNoiDung.split('\n').map(function(p) { return p.trim(); }).filter(function(p) { return p; });
        if (lines.length > 1) {
          var nbkLine = lines.find(function(l) { return l.toLowerCase().includes('bị kiện:') || l.toLowerCase().includes('bị cáo:') || l.toLowerCase().includes('yêu cầu:'); });
          if (nbkLine) tenNBK = nbkLine.split(':')[1].trim();
          else tenNBK = lines[1];
        } else {
          var colonIdx = rawNoiDung.indexOf(':');
          if (colonIdx !== -1) tenNBK = rawNoiDung.substring(colonIdx + 1).trim();
        }

        if (tenNBK && !tenNBK.includes("GMT")) {
          var cleanTenNBK = toTitleCase(cleanHonorificFromName(tenNBK));
          newDSRows.push([
            idDonMoi, "Người bị kiện", don_detectHonorific(cleanTenNBK, "Ông/Bà"), cleanTenNBK, "", "", "", "", ""
          ]);
        }

        addedCount++;
      }
    });

    if (newDonRows.length > 0) {
      sheetDon.getRange(sheetDon.getLastRow() + 1, 1, newDonRows.length, 11).setValues(newDonRows);
    }
    if (sheetDS && newDSRows.length > 0) {
      sheetDS.getRange(sheetDS.getLastRow() + 1, 1, newDSRows.length, 9).setValues(newDSRows);
    }

    SpreadsheetApp.flush();
    return { success: true, count: addedCount, message: "Đã nạp thêm " + addedCount + " đơn mới vào CSDL." };

  } catch (e) {
    return { success: false, error: e.toString() };
  } finally {
    lock.releaseLock();
    if (tempFileId) {
      try { DriveApp.getFileById(tempFileId).setTrashed(true); } catch (e) {}
    }
  }
}

function api_DongBoDonTuExcel() {
  return logic_DongBoDonTuExcel();
}

// =========================================================================
// 5. LƯU & XÓA ĐƠN (CRUD BẢO TOÀN ID)
// =========================================================================

function logic_LuuThongTinDon(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var identity = (typeof auth_GetCurrentUserIdentity === 'function') ? auth_GetCurrentUserIdentity() : null;
    var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");
    var sheetDS = ss.getSheetByName("0_DuongSuDon");
    var idDon = payload.info.id;
    var huongXL = payload.info.huongXuLy || payload.info.trangThai || "Chưa xử lý";
    var thamPhanVal = String(payload.info.thamPhan || "").trim();

    var isNewRecord = !idDon || idDon.includes("TEMP_");
    if (isNewRecord && (!thamPhanVal || thamPhanVal === "Chưa phân công")) {
      if (identity && identity.rawRole !== "VAN_THU" && identity.rawRole !== "LANH_DAO") {
        thamPhanVal = String((identity && identity.judgeName) || config["TEN_THAM_PHAN"] || "Chưa phân công").trim();
      } else {
        thamPhanVal = "Chưa phân công";
      }
    }
    if (!thamPhanVal) thamPhanVal = "Chưa phân công";

    if (!isNewRecord) {
      var finderDon = sheetDon.getRange("A:A").createTextFinder(idDon).matchEntireCell(true).findNext();
      if (finderDon) {
        sheetDon.getRange(finderDon.getRow(), 2, 1, 10).setValues([[
          payload.info.soDon,
          LibDate.parse(payload.info.ngayNhan),
          payload.info.loaiAn,
          payload.info.quanHe,
          payload.info.giaTri,
          huongXL,
          thamPhanVal,
          payload.info.tamUng,
          payload.info.trangThai,
          payload.info.ghiChu
        ]]);
      } else {
        idDon = generateId("DON");
        sheetDon.appendRow([
          idDon, payload.info.soDon, LibDate.parse(payload.info.ngayNhan), payload.info.loaiAn,
          payload.info.quanHe, payload.info.giaTri, huongXL, thamPhanVal,
          payload.info.tamUng, payload.info.trangThai, payload.info.ghiChu
        ]);
      }
    } else {
      idDon = generateId("DON");
      sheetDon.appendRow([
        idDon, payload.info.soDon, LibDate.parse(payload.info.ngayNhan), payload.info.loaiAn,
        payload.info.quanHe, payload.info.giaTri, huongXL, thamPhanVal,
        payload.info.tamUng, payload.info.trangThai, payload.info.ghiChu
      ]);
    }

    if (sheetDS) {
      var dsRanges = sheetDS.getRange("A:A").createTextFinder(idDon).matchEntireCell(true).findAll();
      for (var i = dsRanges.length - 1; i >= 0; i--) {
        sheetDS.deleteRow(dsRanges[i].getRow());
      }

      if (payload.ds && payload.ds.length > 0) {
        var newDSRows = [];
        payload.ds.forEach(function(d) {
          var cleanName = toTitleCase(cleanHonorificFromName(d.hoTen));
          var xh = don_detectHonorific(cleanName, d.xungHo);
          newDSRows.push([
            idDon,
            d.tuCach,
            xh,
            cleanName,
            "'" + d.namSinh,
            d.diaChi,
            "'" + d.sdt,
            "'" + d.cccd,
            d.daiDien || ""
          ]);
        });
        sheetDS.getRange(sheetDS.getLastRow() + 1, 1, newDSRows.length, 9).setValues(newDSRows);
      }
    }

    SpreadsheetApp.flush();
    return { success: true, idDon: idDon, thamPhan: thamPhanVal };
  } catch (e) {
    return { success: false, error: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function api_LuuThongTinDon(payload) {
  return logic_LuuThongTinDon(payload);
}

function logic_LuuNhieuDon_Bulk(payloads) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");
    var sheetDS = ss.getSheetByName("0_DuongSuDon");
    var newDSRows = [];

    payloads.forEach(function(payload) {
      var idDon = payload.info.id;
      var huongXL = payload.info.huongXuLy || payload.info.trangThai || "Chưa xử lý";

      if (idDon && !idDon.includes("TEMP_")) {
        var finder = sheetDon.getRange("A:A").createTextFinder(idDon).matchEntireCell(true).findNext();
        if (finder) {
          sheetDon.getRange(finder.getRow(), 2, 1, 10).setValues([[
            payload.info.soDon, LibDate.parse(payload.info.ngayNhan), payload.info.loaiAn, payload.info.quanHe, payload.info.giaTri,
            huongXL, payload.info.thamPhan, payload.info.tamUng, payload.info.trangThai, payload.info.ghiChu
          ]]);
        }
        if (sheetDS) {
          var dsRanges = sheetDS.getRange("A:A").createTextFinder(idDon).matchEntireCell(true).findAll();
          for (var i = dsRanges.length - 1; i >= 0; i--) {
            sheetDS.deleteRow(dsRanges[i].getRow());
          }
        }
      }
      if (payload.ds && payload.ds.length > 0) {
        payload.ds.forEach(function(d) {
          var cleanName = toTitleCase(cleanHonorificFromName(d.hoTen));
          var xh = don_detectHonorific(cleanName, d.xungHo);
          newDSRows.push([
            idDon,
            d.tuCach,
            xh,
            cleanName,
            "'" + d.namSinh,
            d.diaChi,
            "'" + d.sdt,
            "'" + d.cccd,
            d.daiDien || ""
          ]);
        });
      }
    });

    if (sheetDS && newDSRows.length > 0) sheetDS.getRange(sheetDS.getLastRow() + 1, 1, newDSRows.length, 9).setValues(newDSRows);
    SpreadsheetApp.flush();
    return { success: true };
  } catch (e) {
    return { success: false, error: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function api_LuuNhieuDon_Bulk(payloads) {
  return logic_LuuNhieuDon_Bulk(payloads);
}

function logic_XoaDon(idDon) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var identity = (typeof auth_GetCurrentUserIdentity === 'function') ? auth_GetCurrentUserIdentity() : null;
    if (identity && identity.success && identity.canDeleteCase === false) {
      return { success: false, error: "Tài khoản hiện tại không có quyền xóa hồ sơ đơn." };
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");
    var sheetDS = ss.getSheetByName("0_DuongSuDon");

    var finder = sheetDon.getRange("A:A").createTextFinder(idDon).matchEntireCell(true).findNext();
    if (finder) {
      sheetDon.deleteRow(finder.getRow());
      if (sheetDS) {
        var dsRanges = sheetDS.getRange("A:A").createTextFinder(idDon).matchEntireCell(true).findAll();
        for (var i = dsRanges.length - 1; i >= 0; i--) sheetDS.deleteRow(dsRanges[i].getRow());
      }
      SpreadsheetApp.flush();
      return { success: true };
    }
    return { success: false, error: "Không tìm thấy ID đơn." };
  } catch (e) {
    return { success: false, error: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function api_XoaDon(idDon) {
  return logic_XoaDon(idDon);
}

function logic_XoaNhieuDon(ids) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var identity = (typeof auth_GetCurrentUserIdentity === 'function') ? auth_GetCurrentUserIdentity() : null;
    if (identity && identity.success && identity.canDeleteCase === false) {
      return { success: false, error: "Tài khoản hiện tại không có quyền xóa hồ sơ đơn." };
    }

    if (!ids || ids.length === 0) return { success: true };
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");
    var sheetDS = ss.getSheetByName("0_DuongSuDon");

    var idSet = new Set(ids);
    var dataDon = sheetDon.getDataRange().getValues();
    var newDataDon = [dataDon[0]];
    for (var i = 1; i < dataDon.length; i++) {
      if (!idSet.has(String(dataDon[i][0]).trim())) newDataDon.push(dataDon[i]);
    }
    sheetDon.clearContents();
    if (newDataDon.length > 0) sheetDon.getRange(1, 1, newDataDon.length, newDataDon[0].length).setValues(newDataDon);

    if (sheetDS) {
      var dataDS = sheetDS.getDataRange().getValues();
      var newDataDS = [dataDS[0]];
      for (var j = 1; j < dataDS.length; j++) {
        if (!idSet.has(String(dataDS[j][0]).trim())) newDataDS.push(dataDS[j]);
      }
      sheetDS.clearContents();
      if (newDataDS.length > 0) sheetDS.getRange(1, 1, newDataDS.length, newDataDS[0].length).setValues(newDataDS);
    }

    SpreadsheetApp.flush();
    return { success: true };
  } catch (e) {
    return { success: false, error: e.toString() };
  } finally {
    lock.releaseLock();
  }
}

function api_XoaNhieuDon(ids) {
  return logic_XoaNhieuDon(ids);
}

// =========================================================================
// 6. TRỘN THƯ ĐƠN HỢP NHẤT (CHUYỂN GIAO CHO 6_VanBan.gs)
// =========================================================================

function logic_TronThuChoDon_V2(payload) {
  if (typeof api_RunMailMergeDon_Logic === 'function') {
    return api_RunMailMergeDon_Logic(payload);
  }
  return { success: false, error: "Không tìm thấy động cơ api_RunMailMergeDon_Logic trong 6_VanBan.gs" };
}

function logic_LuuVaTronThuDon_SuperFast(payloadData, payloadMerge) {
  try {
    var saveResult = logic_LuuThongTinDon(payloadData);
    if (!saveResult.success) return { success: false, error: "Lỗi lưu CSDL Đơn: " + saveResult.error };

    if (!payloadMerge) payloadMerge = {};
    if (payloadMerge.idDon && payloadMerge.idDon.includes("TEMP_")) payloadMerge.idDon = saveResult.idDon;
    if (!payloadMerge.idDon) payloadMerge.idDon = saveResult.idDon;

    var mergeResult = (typeof api_RunMailMergeDon_Logic === 'function')
      ? api_RunMailMergeDon_Logic(payloadMerge)
      : logic_TronThuChoDon_V2(payloadMerge);

    if (!mergeResult.success) return { success: false, error: "Lỗi trộn văn bản: " + mergeResult.error };

    return { success: true, idDon: saveResult.idDon, files: mergeResult.files };
  } catch (e) {
    return { success: false, error: "Lỗi gộp luồng Đơn: " + e.toString() };
  }
}

function api_LuuVaTronThuDon_SuperFast(payloadData, payloadMerge) {
  return logic_LuuVaTronThuDon_SuperFast(payloadData, payloadMerge);
}

function logic_DoiChieuDuLieuDon() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetDon = ss.getSheetByName("0_SoNhanDon");

    var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};
    var excelId = extractFolderId(config["ID_EXCEL_DON"]);
    if (!excelId) return { error: "Chưa cấu hình ID Sổ Đơn Gốc (Excel) trong Cài đặt." };

    var donCount = (sheetDon.getLastRow() > 1) ? sheetDon.getLastRow() - 1 : 0;
    var fileInfo = DriveApp.getFileById(excelId);
    var fileName = fileInfo.getName();
    var lastUpdate = LibDate.fmt(fileInfo.getLastUpdated(), 'VN');

    var report = "<div style='padding:10px 12px; background:#eef3ff; border:1px solid #c4d5fd; border-radius:8px; font-size:13.5px; line-height:1.55;'>" +
                   "<b>Tình trạng kết nối sổ đơn:</b><br>" +
                   "- Nguồn Excel: <b>" + fileName + "</b><br>" +
                   "- Lần cập nhật cuối (Văn thư): " + lastUpdate + "<br>" +
                   "- Số đơn đang lưu trên hệ thống: <b>" + donCount + "</b> hồ sơ." +
                 "</div>" +
                 "<p style='font-size:12.5px; color:#526072; margin-top:10px; margin-bottom:0;'>Cơ chế đồng bộ chỉ nạp thêm đơn mới, không ghi đè dữ liệu bạn đã chỉnh sửa.</p>";

    return { success: true, html: report };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function api_DoiChieuDuLieuDon() {
  return logic_DoiChieuDuLieuDon();
}