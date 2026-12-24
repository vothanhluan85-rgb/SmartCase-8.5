/**
 * =========================================================================
 * HỆ THỐNG HỖ TRỢ GIẢI QUYẾT ÁN
 * TỆP: 9_ModuleAI.gs — Động cơ AI phân tầng, Zero-PII, Chỉ mục & Phản biện
 * =========================================================================
 */

var AI_TIERS = {
  FAST: [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview"
  ],
  COPILOT: [
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-flash-lite-latest",
    "gemini-3.6-flash"
  ],
  REASONING: [
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite"
  ]
};

// =========================================================================
// 1. CÔNG CỤ JSON, PHÂN TẦNG MODEL & BỘ LỌC TƯ PHÁP
// =========================================================================

function extractSafeJSON(text) {
  if (!text) return {};
  var str = String(text).trim();

  try { return JSON.parse(str); } catch (e1) {}

  var clean = str.replace(/```(?:json)?/gi, "").replace(/```/g, "").replace(/^`+|`+$/g, "").trim();
  try { return JSON.parse(clean); } catch (e2) {}

  var start = clean.indexOf("{");
  var end = clean.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    var candidate = clean.substring(start, end + 1);
    try { return JSON.parse(candidate); } catch (e3) {
      try {
        var sanitized = candidate
          .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
          .replace(/,\s*([\}\]])/g, "$1");
        return JSON.parse(sanitized);
      } catch (e4) {}
    }
  }
  return {};
}

function ai_GetModelsForTier(tierName) {
  tierName = tierName || "FAST";
  try {
    var cache = CacheService.getScriptCache().get("APP_AI_MODEL_TIERS");
    if (cache) {
      var parsed = JSON.parse(cache);
      var key = "TIER_" + tierName;
      if (parsed[key] && Array.isArray(parsed[key]) && parsed[key].length > 0) {
        return parsed[key];
      }
    }
  } catch (e) {}

  var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};
  var configKey = "AI_TIER_" + tierName;
  if (config[configKey]) {
    try {
      var list = JSON.parse(config[configKey]);
      if (Array.isArray(list) && list.length > 0) return list;
    } catch (e2) {}
  }

  return AI_TIERS[tierName] || AI_TIERS.FAST;
}

function ai_FilterJudicialPersonnel(partyList) {
  if (!partyList || !Array.isArray(partyList)) return [];

  var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};
  var judgeName = String(config["TEN_THAM_PHAN"] || "").toLowerCase().trim();

  var clerkNames = [];
  try {
    var rawClerks = config["DS_THU_KY"];
    var parsedClerks = typeof rawClerks === 'string' ? JSON.parse(rawClerks) : rawClerks;
    if (Array.isArray(parsedClerks)) {
      parsedClerks.forEach(function(c) {
        if (c.ten) clerkNames.push(String(c.ten).toLowerCase().trim());
      });
    }
  } catch (e) {}

  var forbiddenKeywords = [
    "thẩm phán", "thư ký", "kiểm sát viên", "viện kiểm sát", "vks", "vksnd",
    "hội thẩm", "công an", "chấp hành viên", "giám định viên", "người tiến hành tố tụng",
    "hòa giải viên", "cán bộ điều tra", "điều tra viên"
  ];

  function cleanName(n) {
    return String(n || "").toLowerCase().replace(/^(ông\/bà|ông|bà|anh|chị)\s+/i, "").trim();
  }

  return partyList.filter(function(p) {
    if (!p || !p.hoTen) return false;
    var nameLower = cleanName(p.hoTen);
    var tuCachLower = String(p.tuCach || "").toLowerCase();

    if (judgeName && nameLower.includes(cleanName(judgeName))) return false;
    for (var i = 0; i < clerkNames.length; i++) {
      if (clerkNames[i] && nameLower.includes(cleanName(clerkNames[i]))) return false;
    }
    for (var k = 0; k < forbiddenKeywords.length; k++) {
      var kw = forbiddenKeywords[k];
      if (tuCachLower.includes(kw) || nameLower.startsWith(kw + " ") || nameLower === kw) return false;
    }
    return true;
  });
}

// =========================================================================
// 2. LỚP BẢO MẬT & ẨN DANH HÓA 2 CHIỀU (ZERO-PII TOKEN VAULT)
// =========================================================================

function ai_CreateTokenVault(parties) {
  var vault = {
    forward: [], // { find, token } sắp xếp từ chuỗi dài đến ngắn
    reverse: {}  // { token: realValue }
  };

  var roleCounters = {
    ND: 0, BD: 0, YC: 0, BYC: 0, LQ: 0, LC: 0, DD: 0,
    DC: 0, SDT: 0, CCCD: 0, TK: 0, THUA: 0, BS: 0
  };

  function addEntry(realStr, token) {
    var s = String(realStr || "").trim();
    if (!s || s.length < 4) return;
    if (!vault.reverse[token]) vault.reverse[token] = s;
    vault.forward.push({ find: s, token: token });
  }

  (parties || []).forEach(function(p) {
    if (!p) return;
    var tc = String(p.tuCach || "").toLowerCase();
    var prefix = "DUONG_SU";
    if (tc.includes("nguyên đơn") || tc.includes("khởi kiện") || tc.includes("bị hại")) {
      roleCounters.ND++;
      prefix = "NGUYEN_DON_" + roleCounters.ND;
    } else if (tc.includes("bị đơn") || tc.includes("bị kiện") || tc.includes("bị cáo")) {
      roleCounters.BD++;
      prefix = "BI_DON_" + roleCounters.BD;
    } else if (tc.includes("yêu cầu") && !tc.includes("bị")) {
      roleCounters.YC++;
      prefix = "NGUOI_YEU_CAU_" + roleCounters.YC;
    } else if (tc.includes("bị yêu cầu")) {
      roleCounters.BYC++;
      prefix = "NGUOI_BI_YEU_CAU_" + roleCounters.BYC;
    } else if (tc.includes("làm chứng")) {
      roleCounters.LC++;
      prefix = "NGUOI_LAM_CHUNG_" + roleCounters.LC;
    } else {
      roleCounters.LQ++;
      prefix = "NGUOI_LIEN_QUAN_" + roleCounters.LQ;
    }

    var nameToken = "[" + prefix + "]";
    var cleanName = cleanHonorificFromName(p.hoTen || "");
    if (cleanName && cleanName.split(/\s+/).length >= 2) {
      var fullDisplay = (p.xungHo && p.xungHo !== "Ông/Bà" && p.xungHo !== "Tổ chức" ? (p.xungHo + " ") : "") + cleanName;
      vault.reverse[nameToken] = fullDisplay.trim();
      addEntry(fullDisplay, nameToken);
      addEntry(cleanName, nameToken);
      addEntry(cleanName.toUpperCase(), nameToken);
      ["Ông ", "Bà ", "Anh ", "Chị ", "ông ", "bà ", "anh ", "chị "].forEach(function(xh) {
        addEntry(xh + cleanName, nameToken);
      });
    }

    if (p.diaChi && String(p.diaChi).trim().length > 6) {
      roleCounters.DC++;
      var addrToken = "[DIA_CHI_" + prefix + "]";
      addEntry(p.diaChi, addrToken);
    }
    if (p.sdt && String(p.sdt).trim().length >= 8) {
      roleCounters.SDT++;
      addEntry(p.sdt, "[SDT_" + roleCounters.SDT + "]");
    }
    if (p.cccd && String(p.cccd).trim().length >= 8) {
      roleCounters.CCCD++;
      addEntry(p.cccd, "[CCCD_" + roleCounters.CCCD + "]");
    }

    if (p.daiDien) {
      try {
        var reps = typeof p.daiDien === "string" ? JSON.parse(p.daiDien) : p.daiDien;
        if (Array.isArray(reps)) {
          reps.forEach(function(r) {
            var rName = cleanHonorificFromName(r.hoTen || r.name || "");
            if (rName && rName.split(/\s+/).length >= 2) {
              roleCounters.DD++;
              var ddToken = "[DAI_DIEN_" + roleCounters.DD + "]";
              addEntry(rName, ddToken);
              if (r.diaChi || r.address) {
                roleCounters.DC++;
                addEntry(r.diaChi || r.address, "[DIA_CHI_DD_" + roleCounters.DD + "]");
              }
              if (r.sdt || r.phone) {
                roleCounters.SDT++;
                addEntry(r.sdt || r.phone, "[SDT_" + roleCounters.SDT + "]");
              }
              if (r.cccd) {
                roleCounters.CCCD++;
                addEntry(r.cccd, "[CCCD_" + roleCounters.CCCD + "]");
              }
            }
          });
        }
      } catch (eRep) {}
    }
  });

  vault._counters = roleCounters;
  vault.forward.sort(function(a, b) { return b.find.length - a.find.length; });
  return vault;
}

function ai_MaskPII(inputText, vault) {
  if (!inputText) return "";
  var text = String(inputText);
  vault = vault || ai_CreateTokenVault([]);

  // 1. Thay thế các thực thể đã biết từ dài đến ngắn (không phân biệt hoa/thường)
  vault.forward.forEach(function(item) {
    if (!item.find || item.find.length < 4) return;
    try {
      var rx = new RegExp(escapeRegex(item.find), "gi");
      text = text.replace(rx, item.token);
    } catch (e) {}
  });

  var c = vault._counters || { CCCD: 10, SDT: 10, TK: 0, THUA: 0, BS: 0, DC: 10 };

  function registerDynamic(matchStr, prefix, counterKey) {
    for (var tok in vault.reverse) {
      if (vault.reverse[tok] === matchStr) return tok;
    }
    c[counterKey] = (c[counterKey] || 0) + 1;
    var token = "[" + prefix + "_" + c[counterKey] + "]";
    vault.reverse[token] = matchStr;
    return token;
  }

  // 2. Quét Regex dữ liệu nhạy cảm còn sót
  // CCCD / CMND (9 hoặc 12 số đi kèm ngữ cảnh định danh)
  text = text.replace(/(?:cccd|cmnd|căn cước(?:\s+công dân)?|chứng minh(?:\s+nhân dân)?|định danh)\s*(?:số|:)?\s*(\d{9,12})/gi, function(m, num) {
    return m.replace(num, registerDynamic(num, "CCCD", "CCCD"));
  });

  // Số điện thoại Việt Nam
  text = text.replace(/(?:\+84|0)(?:3|5|7|8|9)\d(?:[\.\-\s]?\d{3,4}){2}/g, function(m) {
    return registerDynamic(m, "SDT", "SDT");
  });

  // Số tài khoản ngân hàng / số thẻ
  text = text.replace(/(?:số tài khoản|stk|tài khoản số|số thẻ)\s*(?::)?\s*([0-9\.\-\s]{8,20})/gi, function(m, acc) {
    var cleanAcc = acc.trim();
    if (cleanAcc.length < 8) return m;
    return m.replace(acc, registerDynamic(cleanAcc, "TAI_KHOAN", "TK"));
  });

  // Số thửa đất / tờ bản đồ
  text = text.replace(/(?:thửa(?:\s+đất)?\s*(?:số)?\s*[:.]?\s*[A-Za-z0-9\-\/]+(?:\s*,?\s*tờ\s*(?:bản đồ)?\s*(?:số)?\s*[:.]?\s*\d+)?)/gi, function(m) {
    return registerDynamic(m, "THUA_DAT", "THUA");
  });

  // Biển số xe
  text = text.replace(/\b\d{2}[A-Z]{1,2}[\-\s]?\d{4,5}(?:\.\d{2})?\b/g, function(m) {
    return registerDynamic(m, "BIEN_SO", "BS");
  });

  // Địa chỉ chi tiết dạng số nhà / thôn / tổ dân phố kèm chữ
  text = text.replace(/(?:địa chỉ(?:\s+cư trú|\s+thường trú|\s+tạm trú)?\s*:|thôn|tổ dân phố|tổ\s+\d+|khu phố|số nhà)\s+[^;\n\.\(\)]{8,90}/gi, function(m) {
    if (m.includes("[DIA_CHI_")) return m;
    return registerDynamic(m, "DIA_CHI_CT", "DC");
  });

  return text;
}

function ai_UnmaskPII(text, vault) {
  if (!text || !vault || !vault.reverse) return text || "";
  var out = String(text);
  var tokens = Object.keys(vault.reverse).sort(function(a, b) { return b.length - a.length; });
  tokens.forEach(function(tok) {
    var realVal = vault.reverse[tok];
    if (realVal !== undefined && realVal !== null) {
      out = out.split(tok).join(String(realVal));
    }
  });
  return out;
}

function ai_UnmaskObject(obj, vault) {
  if (!obj || !vault) return obj;
  if (typeof obj === "string") return ai_UnmaskPII(obj, vault);
  if (Array.isArray(obj)) return obj.map(function(item) { return ai_UnmaskObject(item, vault); });
  if (typeof obj === "object") {
    var res = {};
    Object.keys(obj).forEach(function(k) {
      res[k] = ai_UnmaskObject(obj[k], vault);
    });
    return res;
  }
  return obj;
}

// =========================================================================
// 3. TRÍCH XUẤT VĂN BẢN NỘI BỘ QUA GOOGLE DOCS / DRIVE V3 OCR
// =========================================================================

function extractTextFromFile(base64Data, mimeType, fileName, useVietnameseOcr) {
  var tempDocId = null;
  try {
    var decodedData = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decodedData, mimeType || MimeType.MICROSOFT_WORD, fileName || "temp_ocr");

    var resource = { name: "TEMP_OCR_" + new Date().getTime(), mimeType: MimeType.GOOGLE_DOCS };
    var tempFile = useVietnameseOcr
      ? Drive.Files.create(resource, blob, { ocrLanguage: "vi" })
      : Drive.Files.create(resource, blob);
    tempDocId = tempFile.id;

    var doc = DocumentApp.openById(tempDocId);
    return doc.getBody().getText() || "";
  } catch (e) {
    return "";
  } finally {
    if (tempDocId) {
      try { DriveApp.getFileById(tempDocId).setTrashed(true); } catch (ex) {}
    }
  }
}

function ai_ExtractTextFromDriveFile(driveFile) {
  if (!driveFile) return "";
  var mime = driveFile.getMimeType();
  var name = driveFile.getName().toLowerCase();
  var tempId = null;
  try {
    if (mime === MimeType.GOOGLE_DOCS) {
      return DocumentApp.openById(driveFile.getId()).getBody().getText() || "";
    }
    var blob = driveFile.getBlob();
    var isPdfOrImage = (mime === MimeType.PDF || name.endsWith(".pdf") || mime.startsWith("image/"));
    var resource = { name: "TEMP_INDEX_" + Date.now(), mimeType: MimeType.GOOGLE_DOCS };
    var tempFile = isPdfOrImage
      ? Drive.Files.create(resource, blob, { ocrLanguage: "vi" })
      : Drive.Files.create(resource, blob);
    tempId = tempFile.id;
    return DocumentApp.openById(tempId).getBody().getText() || "";
  } catch (e) {
    return "";
  } finally {
    if (tempId) {
      try { DriveApp.getFileById(tempId).setTrashed(true); } catch (ex) {}
    }
  }
}

// =========================================================================
// 4. ĐỘNG CƠ GỌI GEMINI PHÂN TẦNG (HỖ TRỢ GOOGLE SEARCH GROUNDING)
// =========================================================================

function callGeminiByTier(tierName, systemPrompt, userPrompt, attachments, maxTokens, enforceJson, optionsCfg) {
  var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};
  var apiKey = config["GEMINI_API_KEY"];
  if (!apiKey) throw new Error("Chưa cấu hình GEMINI_API_KEY trong Cài đặt hệ thống.");

  optionsCfg = optionsCfg || {};
  var useSearch = Boolean(optionsCfg.useGoogleSearch) && !enforceJson;
  var vault = optionsCfg.vault || null;

  var modelsToTry = ai_GetModelsForTier(tierName);
  var parts = [];

  if (attachments && Array.isArray(attachments) && attachments.length > 0) {
    attachments.forEach(function(att, idx) {
      var fileName = att.fileName || att.name || ("Tai_lieu_" + (idx + 1));
      var mime = att.mimeType || "";
      var fLower = fileName.toLowerCase();

      if (att.textContent && String(att.textContent).trim().length > 0) {
        var cleanText = vault ? ai_MaskPII(att.textContent, vault) : att.textContent;
        parts.push({ text: "\n[TÀI LIỆU VĂN BẢN " + (idx + 1) + ": " + fileName + "]:\n" + cleanText + "\n" });
      } else if (mime.includes("pdf") || fLower.endsWith(".pdf") || mime.includes("image") || mime.startsWith("image/")) {
        var base64Clean = att.base64Data || att.base64 || "";
        if (base64Clean.includes(",")) base64Clean = base64Clean.split(",")[1];

        // Khi có Vault (bảo vệ PII), ưu tiên OCR nội bộ Drive v3 trước để ẩn danh PII trước khi chạm Gemini
        if (vault && !optionsCfg.forceVisionOCR && base64Clean) {
          var ocrText = extractTextFromFile(base64Clean, mime || "application/pdf", fileName, true);
          if (ocrText && ocrText.trim().length > 40) {
            parts.push({ text: "\n[NỘI DUNG TÀI LIỆU ĐÃ ẨN DANH " + (idx + 1) + ": " + fileName + "]:\n" + ai_MaskPII(ocrText, vault) + "\n" });
            return;
          }
        }

        parts.push({
          inlineData: {
            mimeType: (mime.includes("pdf") || fLower.endsWith(".pdf")) ? "application/pdf" : (mime || "image/jpeg"),
            data: base64Clean
          }
        });
      } else if (fLower.endsWith(".docx") || fLower.endsWith(".doc") || mime.includes("word") || mime.includes("officedocument")) {
        var base64Word = att.base64Data || att.base64 || "";
        if (base64Word.includes(",")) base64Word = base64Word.split(",")[1];
        var docxText = extractTextFromFile(base64Word, mime, fileName, false) || "Không trích xuất được nội dung tệp Word.";
        if (vault) docxText = ai_MaskPII(docxText, vault);
        parts.push({ text: "\n[NỘI DUNG TỆP WORD " + (idx + 1) + ": " + fileName + "]:\n" + docxText + "\n" });
      }
    });
  }

  parts.push({ text: userPrompt });

  var genConfig = {
    temperature: 0.0,
    maxOutputTokens: maxTokens || 4096
  };
  if (enforceJson) {
    genConfig.responseMimeType = "application/json";
  }

  function sendRequest(modelName, allowSearch) {
    var payload = {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: parts }],
      generationConfig: genConfig
    };
    if (allowSearch) {
      payload.tools = [{ google_search: {} }];
    }
    var options = {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    };
    var url = "https://generativelanguage.googleapis.com/v1beta/models/" + modelName + ":generateContent?key=" + apiKey;
    return UrlFetchApp.fetch(url, options);
  }

  var lastError = "";

  for (var i = 0; i < modelsToTry.length; i++) {
    var modelName = modelsToTry[i];
    try {
      var resp = sendRequest(modelName, useSearch);
      var code = resp.getResponseCode();
      var respText = resp.getContentText();

      // Nếu bật google_search mà model trả lỗi tool/400 -> tự thử lại không tool
      if (code === 400 && useSearch) {
        resp = sendRequest(modelName, false);
        code = resp.getResponseCode();
        respText = resp.getContentText();
      }

      var json = JSON.parse(respText);

      if (code === 200 && json.candidates && json.candidates[0].content && json.candidates[0].content.parts) {
        var result = json.candidates[0].content.parts.map(function(p) { return p.text || ""; }).join("").trim();
        result = result.replace(/```[a-z]*\n?/gi, "").replace(/```$/g, "").trim();

        // Trích xuất nguồn trích dẫn từ google_search grounding (nếu có)
        if (useSearch && json.candidates[0].groundingMetadata && json.candidates[0].groundingMetadata.groundingChunks) {
          var chunks = json.candidates[0].groundingMetadata.groundingChunks;
          var sources = [];
          var seenUrls = {};
          chunks.forEach(function(ch) {
            if (ch.web && ch.web.uri && !seenUrls[ch.web.uri]) {
              seenUrls[ch.web.uri] = true;
              sources.push("- [" + (ch.web.title || ch.web.uri) + "](" + ch.web.uri + ")");
            }
          });
          if (sources.length > 0) {
            result += "\n\n**Nguồn văn bản pháp luật tham chiếu:**\n" + sources.slice(0, 5).join("\n");
          }
        }

        return result;
      } else {
        lastError = "[" + modelName + " - HTTP " + code + "]: " + (json.error ? json.error.message : respText);
      }
    } catch (e) {
      lastError = "[" + modelName + "]: " + e.message;
    }
  }

  throw new Error("Lỗi kết nối phân tầng AI [" + tierName + "]: " + lastError);
}

// =========================================================================
// 5. QUÉT BÌA HỒ SƠ / ĐƠN KHỞI KIỆN (NHẬP LIỆU BAN ĐẦU)
// =========================================================================

function ai_ParseDocumentForCaseInfo(fileName, mimeType, base64Data) {
  try {
    var att = [{ fileName: fileName, mimeType: mimeType, base64Data: base64Data }];
    var systemPrompt =
      "BẠN LÀ TRỢ LÝ THẨM PHÁN TÒA ÁN NHÂN DÂN.\n" +
      "Nhiệm vụ: Trích xuất thông tin hành chính tư pháp và toàn bộ đương sự từ tài liệu thụ lý ban đầu.\n\n" +
      "QUY TẮC BẮT BUỘC:\n" +
      "1. TUYỆT ĐỐI KHÔNG đưa Thẩm phán, Thư ký, Kiểm sát viên, Cán bộ Công an vào danh sách đương sự.\n" +
      "2. TÁCH ĐỘC LẬP TỪNG ĐƯƠNG SỰ.\n" +
      "3. Tổ chức/Doanh nghiệp/Ngân hàng: xungHo='Tổ chức', namSinh=''. Cá nhân: xungHo='Ông'|'Bà', namSinh='19xx'.\n" +
      "4. Phân loại án chính xác: '1. Hình sự', '2. Dân sự', '3. Hôn nhân', '4. Kinh doanh', '5. Lao động', '6. Hành chính', '7. Việc dân sự', '8. Hòa giải đối thoại'.\n" +
      "5. Số thụ lý: Chỉ lấy phần số gốc.\n" +
      "6. Ngày thụ lý: định dạng YYYY-MM-DD.\n\n" +
      "TRẢ VỀ JSON:\n" +
      "{\"soTL\":\"\",\"ngayTL\":\"YYYY-MM-DD\",\"loaiAn\":\"\",\"quanHe\":\"\",\"parties\":[{\"tuCach\":\"\",\"xungHo\":\"\",\"hoTen\":\"\",\"namSinh\":\"\",\"diaChi\":\"\",\"sdt\":\"\",\"cccd\":\"\",\"daiDien\":\"\"}],\"tomTat\":\"\"}";

    var rawResult = callGeminiByTier("FAST", systemPrompt, "TRÍCH XUẤT THÔNG TIN THỤ LÝ HỒ SƠ:", att, 4096, true);
    var parsed = extractSafeJSON(rawResult);

    if (parsed.parties && Array.isArray(parsed.parties)) {
      parsed.parties = ai_FilterJudicialPersonnel(parsed.parties);
    }

    if (parsed.parties && parsed.parties.length > 0) {
      var ndList = parsed.parties.filter(function(p) {
        var tc = String(p.tuCach || "").toLowerCase();
        return tc.includes("nguyên đơn") || tc.includes("khởi kiện") || (tc.includes("yêu cầu") && !tc.includes("bị"));
      });
      var bdList = parsed.parties.filter(function(p) {
        var tc = String(p.tuCach || "").toLowerCase();
        return tc.includes("bị đơn") || tc.includes("bị kiện") || tc.includes("bị cáo") || tc.includes("bị yêu cầu");
      });

      parsed.nd_Info = ndList.length > 0 ? ndList[0] : parsed.parties[0];
      parsed.bd_Info = bdList.length > 0 ? bdList[0] : (parsed.parties[1] || null);
    }

    return { success: true, data: parsed };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function ai_ParsePetitionScan(fileName, mimeType, base64Data) {
  try {
    var att = [{ fileName: fileName, mimeType: mimeType, base64Data: base64Data }];
    var systemPrompt =
      "BẠN LÀ TRỢ LÝ THẨM PHÁN TÒA ÁN NHÂN DÂN.\n" +
      "Nhiệm vụ: Phân tích đơn khởi kiện / đơn yêu cầu và trích xuất dữ liệu thụ lý đơn.\n\n" +
      "QUY TẮC:\n" +
      "1. Xác định Số đơn, ngày nộp đơn (YYYY-MM-DD).\n" +
      "2. Phân loại chuẩn: '1. Hình sự', '2. Dân sự', '3. Hôn nhân', '4. Kinh doanh', '5. Lao động', '6. Hành chính', '7. Việc dân sự', '8. Hòa giải đối thoại'.\n" +
      "3. Trích xuất Quan hệ pháp luật tranh chấp / Nội dung yêu cầu.\n" +
      "4. Giá trị tranh chấp (dạng số nguyên, không có để '0').\n" +
      "5. Tách danh sách đương sự thành Người khởi kiện, Người bị kiện, Người có quyền lợi nghĩa vụ liên quan.\n\n" +
      "TRẢ VỀ JSON:\n" +
      "{\"soDon\":\"\",\"ngayNhan\":\"YYYY-MM-DD\",\"loaiAn\":\"\",\"quanHe\":\"\",\"giaTri\":\"0\",\"parties\":[{\"tuCach\":\"\",\"xungHo\":\"\",\"hoTen\":\"\",\"namSinh\":\"\",\"diaChi\":\"\",\"sdt\":\"\",\"cccd\":\"\"}]}";

    var rawResult = callGeminiByTier("FAST", systemPrompt, "TRÍCH XUẤT THÔNG TIN ĐƠN KHỞI KIỆN:", att, 4096, true);
    var parsed = extractSafeJSON(rawResult);

    if (parsed.parties && Array.isArray(parsed.parties)) {
      parsed.parties = ai_FilterJudicialPersonnel(parsed.parties);
    }

    return { success: true, data: parsed };
  } catch (e) {
    return { success: false, error: "Lỗi OCR đơn khởi kiện: " + e.message };
  }
}

function ai_ParsePartiesFromScan(base64Data, fileName, mimeType) {
  try {
    var att = [{ fileName: fileName, mimeType: mimeType, base64Data: base64Data }];
    var systemPrompt =
      "BẠN LÀ TRỢ LÝ THẨM PHÁN TÒA ÁN NHÂN DÂN.\n" +
      "Nhiệm vụ: Quét văn bản và trích xuất danh sách đương sự, người đại diện theo ủy quyền, luật sư.\n\n" +
      "QUY TẮC:\n" +
      "1. KHÔNG đưa Thẩm phán, Thư ký, Kiểm sát viên, Cán bộ Công an vào danh sách.\n" +
      "2. Tách rời từng cá nhân.\n\n" +
      "TRẢ VỀ JSON:\n" +
      "{\"parties\":[{\"tuCach\":\"\",\"xungHo\":\"\",\"hoTen\":\"\",\"namSinh\":\"\",\"diaChi\":\"\",\"sdt\":\"\",\"cccd\":\"\",\"daiDien\":[]}]}";

    var rawResult = callGeminiByTier("FAST", systemPrompt, "TRÍCH XUẤT TOÀN BỘ ĐƯƠNG SỰ:", att, 4096, true);
    var parsed = extractSafeJSON(rawResult);
    var filteredParties = ai_FilterJudicialPersonnel(parsed.parties || []);

    return { success: true, data: filteredParties };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// =========================================================================
// 6. BÓC TÁCH TÀI LIỆU CHỨNG CỨ (KÈM ẨN DANH PII ĐỐI VỚI ĐƯƠNG SỰ ĐÃ CÓ)
// =========================================================================

function ai_ParseEvidenceDocument(idVuAn, fileName, mimeType, base64Data, modeOrTargetKey, rawAttachmentsArray) {
  try {
    var mode = "FULL";
    if (modeOrTargetKey === "PARTIES_ONLY" || modeOrTargetKey === "EVIDENCE_ONLY") {
      mode = modeOrTargetKey;
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetAn = ss.getSheetByName("1_SoThuLy");
    var sheetDS = ss.getSheetByName("2_DuongSu");
    if (!sheetAn) throw new Error("Không tìm thấy bảng 1_SoThuLy.");

    var finder = sheetAn.getRange("A:A").createTextFinder(idVuAn).matchEntireCell(true).findNext();
    if (!finder) throw new Error("Không tìm thấy hồ sơ vụ án trong CSDL.");

    var row = finder.getRow();
    var soTL = sheetAn.getRange(row, 2).getValue();
    var loaiAn = sheetAn.getRange(row, 4).getValue();
    var quanHe = sheetAn.getRange(row, 5).getValue();
    var folderUrl = sheetAn.getRange(row, 8).getValue();

    var existingParties = [];
    if (sheetDS && sheetDS.getLastRow() > 1) {
      var dataDS = sheetDS.getDataRange().getValues();
      for (var i = 1; i < dataDS.length; i++) {
        if (String(dataDS[i][0] || "").trim() === String(idVuAn).trim()) {
          existingParties.push({
            tuCach: String(dataDS[i][1] || "Đương sự").trim(),
            xungHo: String(dataDS[i][2] || "Ông/Bà").trim(),
            hoTen: String(dataDS[i][3] || "").trim(),
            namSinh: String(dataDS[i][4] || "").replace(/^'/, "").trim(),
            diaChi: String(dataDS[i][5] || "").trim(),
            sdt: String(dataDS[i][6] || "").replace(/^'/, "").trim(),
            cccd: String(dataDS[i][7] || "").replace(/^'/, "").trim(),
            daiDien: String(dataDS[i][8] || "").trim()
          });
        }
      }
    }

    var att = [];
    if (rawAttachmentsArray && Array.isArray(rawAttachmentsArray) && rawAttachmentsArray.length > 0) {
      att = rawAttachmentsArray;
    } else if (base64Data && base64Data.length < 100 && !base64Data.includes("/")) {
      var driveFile = DriveApp.getFileById(base64Data);
      var driveMime = driveFile.getMimeType();
      var driveName = driveFile.getName();
      fileName = driveName;

      var extractedText = ai_ExtractTextFromDriveFile(driveFile);
      if (extractedText && extractedText.trim().length > 20) {
        att.push({ fileName: driveName, mimeType: driveMime, textContent: extractedText });
      } else {
        var blob = driveFile.getBlob();
        att.push({ fileName: driveName, mimeType: driveMime, base64Data: Utilities.base64Encode(blob.getBytes()) });
      }
    } else if (base64Data) {
      att.push({ fileName: fileName, mimeType: mimeType, base64Data: base64Data });
    }

    if (att.length === 0) throw new Error("Không có tệp tin hoặc hình ảnh nào để xử lý.");

    return ai_ExecuteStructuredExtraction(soTL, loaiAn, quanHe, folderUrl, idVuAn, att, fileName, mode, existingParties);
  } catch (e) {
    return { success: false, error: "Lỗi bóc tách tài liệu: " + e.message };
  }
}

function ai_ExecuteStructuredExtraction(soTL, loaiAn, quanHe, folderUrl, idVuAn, attachments, sourceDocNames, mode, existingParties) {
  existingParties = existingParties || [];
  mode = mode || "FULL";

  var vault = ai_CreateTokenVault(existingParties);
  var partiesContext = existingParties.map(function(p, idx) {
    var maskedName = ai_MaskPII(p.hoTen, vault);
    return "[STT " + (idx + 1) + "] " + p.tuCach + ": " + maskedName + " (Năm sinh: " + (p.namSinh ? "CÓ" : "CHƯA CÓ") + ", Địa chỉ: " + (p.diaChi ? "CÓ" : "CHƯA CÓ") + ")";
  }).join("\n");

  var systemPrompt =
    "BẠN LÀ TRỢ LÝ THẨM PHÁN TÒA ÁN NHÂN DÂN CHUYÊN TRÁCH THẨM ĐỊNH HỒ SƠ.\n" +
    "Nhiệm vụ: Phân tích tài liệu tố tụng theo chế độ: '" + mode + "'. Các đương sự đã có được mã hóa bằng token dạng [NGUYEN_DON_1], [BI_DON_1]...; hãy giữ nguyên các token này nếu nhắc tới họ.\n\n" +
    "QUY TẮC:\n" +
    "1. ĐỐI SOÁT CHỦ NGÔN LỜI KHAI: Lời khai của Nguyên đơn -> '{Lời khai Nguyên đơn}'; của Bị đơn -> '{Lời khai Bị đơn}'; của Người liên quan -> '{Lời khai Người có quyền lợi, nghĩa vụ liên quan}'. KHÔNG ghi vào '{Lời khai đương sự}'.\n" +
    "2. CÔ LẬP BIÊN LAI ÁN PHÍ: Thông tin biên lai tạm ứng án phí đưa vào '{Biên lai tạm ứng án phí}' và '{Số biên lai}'; TUYỆT ĐỐI KHÔNG đưa biên lai thu tiền vào '{Tài liệu kèm theo đơn khởi kiện}'.\n" +
    "3. NỘI DUNG THỎA THUẬN HÒA GIẢI: Nếu là biên bản hòa giải thành -> đưa vào '{Nội dung thỏa thuận}'.\n\n" +
    "TRẢ VỀ JSON CHUẨN:\n" +
    "{\"mode\":\"" + mode + "\",\"isMismatch\":false,\"mismatchReason\":\"\",\"updatedExistingParties\":[],\"newParties\":[],\"extracted\":{\"{Lời khai Nguyên đơn}\":\"\",\"{Lời khai Bị đơn}\":\"\",\"{Lời khai Người có quyền lợi, nghĩa vụ liên quan}\":\"\",\"{Nội dung vụ án}\":\"\",\"{Nội dung thỏa thuận}\":\"\",\"{Quan hệ hôn nhân}\":\"\",\"{Thỏa thuận con chung}\":\"\",\"{Cấp dưỡng nuôi con}\":\"\",\"{Tài sản chung}\":\"\",\"{Nợ chung}\":\"\",\"{Thỏa thuận án phí}\":\"\",\"{Biên lai tạm ứng án phí}\":\"\",\"{Số biên lai}\":\"\",\"{Ngày biên lai}\":\"\",\"{Cơ quan thu tiền}\":\"\",\"{Hợp đồng tín dụng}\":\"\",\"{Dư nợ tín dụng}\":\"\",\"{Vị trí tài sản tranh chấp}\":\"\",\"{Tài sản tranh chấp}\":\"\",\"{Tài liệu kèm theo đơn khởi kiện}\":\"\"}}\n\n" +
    "DANH SÁCH ĐƯƠNG SỰ ĐÃ CÓ:\n" + (partiesContext || "Chưa có đương sự nào");

  var rawResult = callGeminiByTier("FAST", systemPrompt, "TIẾN HÀNH BÓC TÁCH TÀI LIỆU VỤ ÁN:", attachments, 4096, true, { vault: vault });
  var parsedData = ai_UnmaskObject(extractSafeJSON(rawResult), vault);

  if (parsedData.updatedExistingParties) {
    parsedData.updatedExistingParties = ai_FilterJudicialPersonnel(parsedData.updatedExistingParties);
  }
  if (parsedData.newParties) {
    parsedData.newParties = ai_FilterJudicialPersonnel(parsedData.newParties);
  }

  var extractedFields = (parsedData.extracted && typeof parsedData.extracted === "object")
    ? parsedData.extracted
    : Object.assign({}, parsedData);

  if (!parsedData.extracted) {
    delete extractedFields.mode;
    delete extractedFields.isMismatch;
    delete extractedFields.mismatchReason;
    delete extractedFields.replacedJoinedNames;
    delete extractedFields.updatedExistingParties;
    delete extractedFields.newParties;
  }

  var cleanVariables = {};
  var cleanNarratives = {};

  for (var key in extractedFields) {
    var val = String(extractedFields[key] || "").trim();
    if (val && val !== "..." && val !== "---" && val !== "undefined" && val !== "null") {
      var formattedKey = (key.startsWith("{") && key.endsWith("}")) ? key : ("{" + key + "}");
      cleanVariables[formattedKey] = val;
      if (formattedKey.includes("Lời khai") || formattedKey.includes("Nội dung")) {
        cleanNarratives[formattedKey] = val;
      }
    }
  }

  var currentMemory = {};
  if (folderUrl && typeof readCaseMemoryFromDrive === 'function') {
    currentMemory = readCaseMemoryFromDrive(folderUrl);
    currentMemory.variables = Object.assign({}, currentMemory.variables || {}, currentMemory.placeholders || {}, cleanVariables);
    currentMemory.narratives = Object.assign({}, currentMemory.narratives || {}, cleanNarratives);

    var lkND = currentMemory.variables["{Lời khai Nguyên đơn}"] || currentMemory.variables["{Lời khai Người khởi kiện}"] || "";
    var lkBD = currentMemory.variables["{Lời khai Bị đơn}"] || currentMemory.variables["{Lời khai Người bị kiện}"] || "";
    var lkLQ = currentMemory.variables["{Lời khai Người có quyền lợi, nghĩa vụ liên quan}"] || "";

    var synthesizedStatements = [];
    if (lkND) synthesizedStatements.push("1. Lời khai của Nguyên đơn:\n" + lkND);
    if (lkBD) synthesizedStatements.push("2. Lời khai của Bị đơn:\n" + lkBD);
    if (lkLQ) synthesizedStatements.push("3. Lời khai của Người có quyền lợi, nghĩa vụ liên quan:\n" + lkLQ);

    if (synthesizedStatements.length > 0) {
      currentMemory.variables["{Lời khai đương sự}"] = synthesizedStatements.join("\n\n");
      cleanVariables["{Lời khai đương sự}"] = currentMemory.variables["{Lời khai đương sự}"];
    }

    if (currentMemory.variables["{Tài liệu kèm theo đơn khởi kiện}"]) {
      var docsLines = currentMemory.variables["{Tài liệu kèm theo đơn khởi kiện}"].split("\n");
      var cleanDocsLines = docsLines.filter(function(line) {
        return !/biên lai|tạm ứng án phí|nộp tiền tạm ứng/i.test(line);
      });
      currentMemory.variables["{Tài liệu kèm theo đơn khởi kiện}"] = cleanDocsLines.join("\n").trim();
      cleanVariables["{Tài liệu kèm theo đơn khởi kiện}"] = currentMemory.variables["{Tài liệu kèm theo đơn khởi kiện}"];
    }

    if (typeof saveCaseMemoryToDrive === 'function') {
      saveCaseMemoryToDrive(folderUrl, currentMemory);
    }
  }

  return {
    success: true,
    mode: mode,
    isMismatch: (parsedData.isMismatch === true),
    mismatchReason: parsedData.mismatchReason || "Số thụ lý hoặc đương sự trên tài liệu không khớp với hồ sơ đang mở.",
    replacedJoinedNames: parsedData.replacedJoinedNames || [],
    updatedExistingParties: parsedData.updatedExistingParties || [],
    newParties: parsedData.newParties || [],
    extractedVariables: cleanVariables,
    extractedNarratives: cleanNarratives,
    sourceDocs: sourceDocNames,
    currentMemory: currentMemory
  };
}

// =========================================================================
// 7. LẬP CHỈ MỤC TÀI LIỆU DRIVE HỒ SƠ (LƯU VÀO _case_memory.json)
// =========================================================================

function ai_IndexCaseDriveDocuments(idVuAn) {
  try {
    if (!idVuAn) return { success: false, error: "Chưa chọn vụ án." };
    var caseDetail = (typeof layDuLieuChiTiet === 'function') ? layDuLieuChiTiet(idVuAn) : {};
    if (caseDetail.error || !caseDetail.info || !caseDetail.info.folderUrl) {
      return { success: false, error: "Hồ sơ chưa có thư mục Google Drive." };
    }

    var folderUrl = caseDetail.info.folderUrl;
    var folderId = extractFolderId(folderUrl);
    if (!folderId) return { success: false, error: "ID thư mục Drive không hợp lệ." };

    var memory = (typeof readCaseMemoryFromDrive === 'function') ? readCaseMemoryFromDrive(folderUrl) : {};
    memory.ai_memory = memory.ai_memory || {};
    var existingIndex = Array.isArray(memory.ai_memory.doc_index) ? memory.ai_memory.doc_index : [];
    var indexById = {};
    existingIndex.forEach(function(item) { indexById[item.fileId] = item; });

    var vault = ai_CreateTokenVault(caseDetail.ds || []);
    var folder = DriveApp.getFolderById(folderId);
    var files = folder.getFiles();

    var updatedList = [];
    var newlyIndexed = 0;

    while (files.hasNext()) {
      var f = files.next();
      var fName = f.getName();
      var fLow = fName.toLowerCase();
      var mime = f.getMimeType();
      var updatedTs = f.getLastUpdated().getTime();

      if (fName.startsWith("~$") || fName === "_case_memory.json" || fName.startsWith("[TEMP]")) continue;
      if (!(mime === MimeType.GOOGLE_DOCS || mime === MimeType.PDF || fLow.endsWith(".docx") || fLow.endsWith(".doc") || fLow.endsWith(".pdf"))) continue;

      var prev = indexById[f.getId()];
      if (prev && prev.updatedTs === updatedTs && prev.summary) {
        updatedList.push(prev);
        continue;
      }

      var rawText = ai_ExtractTextFromDriveFile(f);
      if (!rawText || rawText.trim().length < 20) {
        updatedList.push({
          fileId: f.getId(),
          fileName: fName,
          updatedTs: updatedTs,
          docType: "Tệp scan / chưa trích xuất chữ",
          summary: "Chưa có văn bản chữ để lập chỉ mục."
        });
        continue;
      }

      var maskedSample = ai_MaskPII(rawText.substring(0, 6000), vault);
      var sumPrompt = "Phân loại ngắn tên loại văn bản và tóm tắt nội dung cốt lõi (3-5 dòng, giữ nguyên các token [NGUYEN_DON_1]... và mốc ngày/số tiền) từ văn bản sau. Trả về JSON: {\"docType\":\"\",\"summary\":\"\"}";
      var rawSum = callGeminiByTier("FAST", "BẠN LÀ TRỢ LÝ THẨM PHÁN.", sumPrompt + "\n\nTÊN TỆP: " + fName + "\nNỘI DUNG:\n" + maskedSample, [], 1024, true);
      var parsedSum = ai_UnmaskObject(extractSafeJSON(rawSum), vault);

      updatedList.push({
        fileId: f.getId(),
        fileName: fName,
        updatedTs: updatedTs,
        docType: parsedSum.docType || "Tài liệu hồ sơ",
        summary: parsedSum.summary || ""
      });
      newlyIndexed++;
    }

    memory.ai_memory.doc_index = updatedList;
    memory.ai_memory.lastIndexed = new Date().toISOString();
    if (typeof saveCaseMemoryToDrive === 'function') {
      saveCaseMemoryToDrive(folderUrl, memory);
    }

    return {
      success: true,
      totalDocs: updatedList.length,
      newlyIndexed: newlyIndexed,
      docIndex: updatedList
    };
  } catch (e) {
    return { success: false, error: "Lỗi lập chỉ mục tài liệu: " + e.message };
  }
}

// =========================================================================
// 8. TRỢ LÝ TƯƠNG TÁC (ZERO-PII + PERSISTENT MEMORY + GROUNDING + PHẢN BIỆN)
// =========================================================================

function ai_ProcessAssistantChat(userMessage, contextData) {
  try {
    contextData = contextData || {};
    var scope = contextData.scope || "GLOBAL";
    var currentDateStr = contextData.currentDateVN || Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy");
    var lowMsg = String(userMessage || "").toLowerCase().trim();

    if (lowMsg === "ping") {
      return { success: true, reply: "Kết nối phân tích dữ liệu hoạt động bình thường." };
    }

    var systemActions =
      "\n[LỆNH THAO TÁC HỆ THỐNG — CHỈ ĐÍNH KÈM KHI THỰC SỰ PHÙ HỢP]:\n" +
      "- Mở sổ thụ lý: [ACTION:appNavigate:view-list::Mở Sổ Thụ Lý]\n" +
      "- Mở sổ nhận đơn: [ACTION:appNavigate:view-danh-sach-don::Mở Sổ Nhận Đơn]\n" +
      "- Mở lịch công tác: [ACTION:appNavigate:view-schedule::Mở Lịch Công Tác]\n" +
      "- Mở kế hoạch & tiến độ: [ACTION:appNavigate:view-planner::Mở Kế Hoạch & Tiến Độ]\n" +
      "- Mở hồ sơ án: [ACTION:moChiTiet:ID_HOẶC_SỐ_TL::Mở Hồ Sơ Án]\n" +
      "- Mở chi tiết đơn: [ACTION:moChiTietDon:ID_HOẶC_SỐ_ĐƠN::Mở Chi Tiết Đơn]\n" +
      "- Mở soạn văn bản: [ACTION:openDraftingModal:ID_VỤ_ÁN:TÊN_MẪU::Soạn Văn Bản]\n" +
      "- Lên lịch làm việc: [ACTION:openTaskModal:ID_VỤ_ÁN:NỘI_DUNG::Lên Lịch Làm Việc]\n" +
      "- Cập nhật kết quả: [ACTION:openResolutionModal:::Cập Nhật Kết Quả]\n" +
      "- Tính án phí NQ 326: [ACTION:openAnPhiModal:::Tính Án Phí NQ 326]\n" +
      "- Rà soát đương sự: [ACTION:openWizardCapNhatDuongSu:::Rà Soát Đương Sự]\n" +
      "- Mở Drive vụ án: [ACTION:openDetailDrive:::Mở Drive Vụ Án]";

    var vault = null;
    var caseFolderUrl = "";
    var memoryObj = {};
    var systemPrompt = "";
    var maskedUserPrompt = userMessage;

    if (scope === "CASE" && contextData.caseInfo) {
      var c = contextData.caseInfo;
      var parties = contextData.caseParties || [];
      vault = ai_CreateTokenVault(parties);

      caseFolderUrl = c.folderUrl || "";
      if (caseFolderUrl && typeof readCaseMemoryFromDrive === 'function') {
        memoryObj = readCaseMemoryFromDrive(caseFolderUrl);
      }

      var aiMem = memoryObj.ai_memory || {};
      var docIndex = Array.isArray(aiMem.doc_index) ? aiMem.doc_index : [];
      var chatHist = Array.isArray(aiMem.chat_history) ? aiMem.chat_history.slice(-8) : [];

      var partiesMasked = parties.map(function(p) {
        var fakeName = ai_MaskPII(p.hoTen, vault);
        return p.tuCach + ": " + fakeName + " (SN: " + (p.namSinh ? "Đã có" : "Chưa có") + ", Địa chỉ: " + (p.diaChi ? "Đã có" : "Chưa có") + ")";
      }).join(";\n");

      var onDemandVars = Object.assign({}, memoryObj.variables || {}, contextData.variables || {});
      var maskedVarsStr = ai_MaskPII(JSON.stringify(onDemandVars), vault);
      var maskedDocIndexStr = docIndex.length > 0
        ? ai_MaskPII(docIndex.map(function(d) { return "- " + d.fileName + " (" + d.docType + "): " + d.summary; }).join("\n"), vault)
        : "Chưa lập chỉ mục tài liệu Drive.";
      var maskedHistoryStr = chatHist.length > 0
        ? ai_MaskPII(chatHist.map(function(h) { return (h.role === "user" ? "Thẩm phán: " : "Trợ lý: ") + h.text; }).join("\n"), vault)
        : "";

      maskedUserPrompt = ai_MaskPII(userMessage, vault);

      systemPrompt =
        "BẠN LÀ TRỢ LÝ NGHIỆP VỤ HỖ TRỢ THẨM PHÁN TÒA ÁN NHÂN DÂN TRONG HỒ SƠ: '" + (c.soTL || "Đang mở") + "'.\n" +
        "NGÀY HIỆN TẠI: " + currentDateStr + ".\n\n" +
        "LƯU Ý BẢO MẬT: Toàn bộ tên đương sự và thông tin định danh đã được mã hóa thành token ([NGUYEN_DON_1], [BI_DON_1]...). Hãy sử dụng chính xác các token này trong câu trả lời.\n\n" +
        "THÔNG TIN VỤ ÁN (ĐÃ ẨN DANH):\n" +
        "- Số thụ lý: " + c.soTL + " | Ngày thụ lý: " + (c.ngayTL || "---") + " | Hạn giải quyết: " + (c.hanGQ || "---") + "\n" +
        "- Loại án: " + c.loaiAn + " | Quan hệ tranh chấp: " + c.quanHe + "\n" +
        "- Thành phần đương sự:\n" + (partiesMasked || "Chưa có thông tin") + "\n\n" +
        "CHỈ MỤC TÀI LIỆU TRONG DRIVE:\n" + maskedDocIndexStr + "\n\n" +
        "DỮ LIỆU ĐÃ GHI NHẬN TRONG HỒ SƠ:\n" + maskedVarsStr + "\n\n" +
        (maskedHistoryStr ? ("NGỮ CẢNH HỘI THOẠI GẦN ĐÂY:\n" + maskedHistoryStr + "\n\n") : "") +
        systemActions + "\n\n" +
        "QUY TẮC PHẢN HỒI:\n" +
        "1. Văn phong hành chính tư pháp chuẩn mực, ngắn gọn, chính xác căn cứ pháp luật hiện hành (BLDS 2015, BLTTDS 2015, Luật HNGĐ 2014, Luật TTHC 2015, Luật HGĐT 2020, NQ 326/2016/UBTVQH14).\n" +
        "2. Khi tư vấn/phân tích hồ sơ, trình bày 2 phần rõ ràng: (a) Hướng đề xuất & Căn cứ pháp lý; (b) Phản biện / Rủi ro tố tụng & Chứng cứ cần kiểm chứng.\n" +
        "3. Không bịa đặt số liệu hoặc điều luật nếu không chắc chắn.";

    } else if (scope === "DON" && contextData.donInfo) {
      var d = contextData.donInfo;
      vault = ai_CreateTokenVault(d.chiTietDuongSu || []);
      maskedUserPrompt = ai_MaskPII(userMessage, vault);

      systemPrompt =
        "BẠN LÀ TRỢ LÝ NGHIỆP VỤ HỖ TRỢ THẨM PHÁN XEM XÉT ĐƠN KHỞI KIỆN / ĐƠN YÊU CẦU.\n" +
        "NGÀY HIỆN TẠI: " + currentDateStr + ".\n" +
        "THÔNG TIN ĐƠN (ĐÃ ẨN DANH):\n" +
        "- Số đơn: " + (d.soDon || "---") + " | Ngày nhận: " + (d.ngayNhan || "---") + "\n" +
        "- Phân loại: " + (d.loaiAn || "---") + " | Quan hệ: " + ai_MaskPII(d.quanHe || "---", vault) + "\n" +
        "- Trạng thái: " + (d.trangThai || "---") + "\n" +
        systemActions + "\n\n" +
        "QUY TẮC: Kiểm tra chặt Điều 189, 191, 192, 193, 194 BLTTDS 2015 và thẩm quyền theo Điều 26–40 BLTTDS. Nêu rõ hướng xử lý và các rủi ro cần kiểm chứng.";

    } else {
      vault = ai_CreateTokenVault([]);
      maskedUserPrompt = ai_MaskPII(userMessage, vault);

      systemPrompt =
        "BẠN LÀ TRỢ LÝ NGHIỆP VỤ TÒA ÁN NHÂN DÂN.\n" +
        "NGÀY HIỆN TẠI: " + currentDateStr + ".\n" +
        systemActions + "\n\n" +
        "QUY TẮC PHẢN HỒI:\n" +
        "- Ngôn phong trang trọng, chuẩn mực tư pháp, rành mạch, ngắn gọn.\n" +
        "- Không bịa đặt dữ liệu; khi đề xuất hành động hệ thống thì chèn [ACTION:...] phù hợp.";
    }

    var enableSearch = (lowMsg.length > 15 && !lowMsg.startsWith("ping"));
    var rawReply = callGeminiByTier("COPILOT", systemPrompt, maskedUserPrompt, contextData.attachments || [], 4096, false, {
      vault: vault,
      useGoogleSearch: enableSearch
    });

    var finalReply = vault ? ai_UnmaskPII(rawReply, vault) : rawReply;

    // Lưu lịch sử hội thoại bền vững vào _case_memory.json (khi ở trong hồ sơ vụ án)
    if (scope === "CASE" && caseFolderUrl && typeof saveCaseMemoryToDrive === 'function') {
      try {
        memoryObj.ai_memory = memoryObj.ai_memory || {};
        var hist = Array.isArray(memoryObj.ai_memory.chat_history) ? memoryObj.ai_memory.chat_history : [];
        hist.push({ role: "user", text: String(userMessage || "").substring(0, 1000), ts: new Date().toISOString() });
        hist.push({ role: "assistant", text: String(finalReply || "").substring(0, 2000), ts: new Date().toISOString() });
        if (hist.length > 16) hist = hist.slice(-16);
        memoryObj.ai_memory.chat_history = hist;
        saveCaseMemoryToDrive(caseFolderUrl, memoryObj);
      } catch (eSaveMem) {}
    }

    return { success: true, reply: finalReply };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// =========================================================================
// 9. AI DỰ THẢO & XUẤT VĂN BẢN THỰC TẾ RA DRIVE (NGHỊ ĐỊNH 30/2020/NĐ-CP)
// =========================================================================

function ai_ExportDocumentToDrive(payload) {
  try {
    if (!payload || !payload.instruction) {
      return { success: false, error: "Vui lòng nhập yêu cầu nội dung văn bản cần soạn thảo." };
    }
    if (typeof vb_ExportStructuredDocToDrive !== 'function') {
      return { success: false, error: "Chưa có hàm vb_ExportStructuredDocToDrive trong 6_VanBan.gs." };
    }

    var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};
    var folderUrl = "";
    var parties = [];
    var contextText = "";
    var judgeName = config["TEN_THAM_PHAN"] || "";

    if (payload.idVuAn) {
      var caseData = (typeof layDuLieuChiTiet === 'function') ? layDuLieuChiTiet(payload.idVuAn) : {};
      if (caseData.error) return { success: false, error: caseData.error };
      var info = caseData.info || {};
      folderUrl = info.folderUrl || "";
      parties = caseData.ds || [];
      if (info.thamPhan) judgeName = info.thamPhan;

      contextText = "HỒ SƠ VỤ ÁN: Số thụ lý " + info.soTL + " | Ngày TL: " + info.ngayTL + " | Loại án: " + info.loaiAn + " | Quan hệ: " + info.quanHe + "\n" +
                    "BIẾN ĐÃ LƯU: " + JSON.stringify(caseData.variables || {});
    } else if (payload.idDon && typeof backend_LayDuLieuChiTietDon === 'function') {
      var donData = backend_LayDuLieuChiTietDon(payload.idDon);
      if (donData.error) return { success: false, error: donData.error };
      var dInfo = donData.info || {};
      parties = donData.ds || [];
      if (dInfo.thamPhan && dInfo.thamPhan !== "Chưa phân công") judgeName = dInfo.thamPhan;
      if (typeof api_GetDonFolderUrl === 'function') folderUrl = api_GetDonFolderUrl(payload.idDon) || "";

      contextText = "HỒ SƠ ĐƠN: Số đơn " + dInfo.soDon + " | Phân loại: " + dInfo.loaiAn + " | Quan hệ: " + dInfo.quanHe;
    }

    if (!folderUrl || !folderUrl.includes("http")) {
      return { success: false, error: "Hồ sơ chưa có thư mục Google Drive để lưu văn bản." };
    }

    var vault = ai_CreateTokenVault(parties);
    var partiesMasked = parties.map(function(p) {
      return p.tuCach + ": " + ai_MaskPII(p.hoTen, vault) +
        (p.namSinh ? (", sinh năm " + p.namSinh) : "") +
        (p.diaChi ? (", địa chỉ: " + ai_MaskPII(p.diaChi, vault)) : "");
    }).join("\n");

    var systemPrompt =
      "BẠN LÀ CHUYÊN GIA SOẠN THẢO VĂN BẢN TỐ TỤNG TÒA ÁN NHÂN DÂN VIỆT NAM.\n" +
      "Nhiệm vụ: Dự thảo văn bản hoàn chỉnh theo đúng thể thức Nghị định 30/2020/NĐ-CP và mẫu tố tụng TANDTC. Giữ nguyên các token [NGUYEN_DON_1], [DIA_CHI_...] nếu dùng đến.\n\n" +
      "TRẢ VỀ JSON CHUẨN:\n" +
      "{\"fileName\":\"Tên tệp ngắn gọn\",\"soVanBan\":\"Số: ....../" + new Date().getFullYear() + "/...\",\"title\":\"TIÊU ĐỀ IN HOA\",\"subTitle\":\"Tiêu đề phụ nếu có\",\"paragraphs\":[{\"text\":\"Nội dung đoạn...\",\"bold\":false,\"italic\":false,\"align\":\"justify\"}],\"signerTitle\":\"THẨM PHÁN\"}";

    var userPrompt =
      "YÊU CẦU SOẠN THẢO: " + ai_MaskPII(payload.instruction, vault) + "\n\n" +
      "THÔNG TIN ĐƯƠNG SỰ:\n" + (partiesMasked || "Chưa có") + "\n\n" +
      "NGỮ CẢNH HỒ SƠ:\n" + ai_MaskPII(contextText, vault);

    var rawJson = callGeminiByTier("REASONING", systemPrompt, userPrompt, [], 8192, true, { vault: vault, useGoogleSearch: false });
    var docSpec = ai_UnmaskObject(extractSafeJSON(rawJson), vault);

    if (!docSpec || !Array.isArray(docSpec.paragraphs) || docSpec.paragraphs.length === 0) {
      return { success: false, error: "Không thể dựng cấu trúc văn bản từ phản hồi AI." };
    }

    docSpec.signerName = toTitleCase(cleanHonorificFromName(judgeName)).toUpperCase();
    docSpec.ngayBanHanhText = LibDate.toVNText(new Date(), false);

    var docName = docSpec.fileName || ("Dự thảo văn bản - " + Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd.MM.yyyy"));
    var exportRes = vb_ExportStructuredDocToDrive(folderUrl, docName, docSpec);
    if (!exportRes || !exportRes.success) {
      return { success: false, error: exportRes ? exportRes.error : "Lỗi lưu tệp Google Docs." };
    }

    return { success: true, file: exportRes };
  } catch (e) {
    return { success: false, error: "Lỗi xuất văn bản AI: " + e.message };
  }
}

// =========================================================================
// 10. TẠO PHÔI BIỂU MẪU VĨ MÔ & SOẠN MẪU RỖNG
// =========================================================================

function backend_CreateTemplateFromDoc(fileName, mimeType, base64Data, targetFileId, newFileName) {
  var tempDocId = null;
  try {
    var config = (typeof getConfigFromSheet === 'function') ? getConfigFromSheet() : {};
    var templateFolderId = extractFolderId(config["ID_THUMUC_MAU"]);
    if (!templateFolderId) throw new Error("Chưa cấu hình ID Thư mục 'BIỂU MẪU ÁN' trong Cài đặt.");

    var templateFolder = DriveApp.getFolderById(templateFolderId);
    var decodedData = Utilities.base64Decode(base64Data);
    var blob = Utilities.newBlob(decodedData, mimeType || MimeType.MICROSOFT_WORD, fileName);

    var resource = { name: "[TEMP_AI_CONVERT] " + fileName, mimeType: MimeType.GOOGLE_DOCS };
    var createdTemp = Drive.Files.create(resource, blob);
    tempDocId = createdTemp.id;
    var doc = DocumentApp.openById(tempDocId);
    var body = doc.getBody();
    var textContent = body.getText();

    var systemPrompt =
      "BẠN LÀ CHUYÊN GIA KIẾN TRÚC VĂN BẢN TỐ TỤNG TÒA ÁN NHÂN DÂN.\n" +
      "Nhiệm vụ: Phân tích văn bản mẫu cũ để thay thế thông tin cá biệt bằng các mã {Placeholder} chuẩn hóa.\n\n" +
      "QUY TẮC VĨ MÔ:\n" +
      "1. Khối đương sự đầu Bản án / Quyết định / Biên bản -> thay cả khối bằng: {Đương sự}\n" +
      "2. Khối Kính gửi thông báo tố tụng -> thay bằng: {Đương sự thông báo}\n" +
      "3. Khối thỏa thuận hòa giải thành -> thay bằng: {Nội dung thỏa thuận}\n" +
      "4. Khối nội dung vụ án trong Bản án -> thay bằng: {Nội dung vụ án}\n" +
      "5. Công văn mở: người nhận -> {NGƯỜI NHẬN}, địa chỉ -> {Địa chỉ người nhận}\n" +
      "6. Số thụ lý -> {Số thụ lý}, ngày -> {ngày thụ lý} / {ngày ban hành}, Thẩm phán -> {THẨM PHÁN}\n\n" +
      "TRẢ VỀ JSON: {\"templateType\":\"\",\"replacements\":[{\"find\":\"\",\"replace\":\"\"}]}";

    var rawResult = callGeminiByTier("COPILOT", systemPrompt, "VĂN BẢN GỐC:\n" + textContent, [], 4096, true);
    var parsedAI = extractSafeJSON(rawResult);
    var mapping = parsedAI.replacements || [];
    var replacementCount = 0;

    function applyReplacementsToContainer(container) {
      if (!container) return;
      mapping.forEach(function(item) {
        if (item.find && item.replace) {
          try {
            var safeFind = String(item.find).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            var safeReplace = String(item.replace).replace(/\$/g, "$$$$");
            container.replaceText(safeFind, safeReplace);
            replacementCount++;
          } catch (errRep) {}
        }
      });
    }

    applyReplacementsToContainer(body);
    applyReplacementsToContainer(doc.getHeader());
    applyReplacementsToContainer(doc.getFooter());
    doc.saveAndClose();

    var finalDocId = "";
    var finalDocName = "";

    if (targetFileId) {
      var targetDoc = DocumentApp.openById(targetFileId);
      var targetBody = targetDoc.getBody();
      targetBody.clear();

      var tempDocOpened = DocumentApp.openById(tempDocId);
      var tempBody = tempDocOpened.getBody();
      for (var c = 0; c < tempBody.getNumChildren(); c++) {
        var child = tempBody.getChild(c).copy();
        var type = child.getType();
        if (type === DocumentApp.ElementType.PARAGRAPH) targetBody.appendParagraph(child.asParagraph());
        else if (type === DocumentApp.ElementType.TABLE) targetBody.appendTable(child.asTable());
        else if (type === DocumentApp.ElementType.LIST_ITEM) targetBody.appendListItem(child.asListItem());
      }
      if (targetBody.getNumChildren() > 1 && targetBody.getChild(0).asParagraph().getText() === "") {
        targetBody.removeChild(targetBody.getChild(0));
      }
      targetDoc.saveAndClose();
      finalDocId = targetFileId;
      finalDocName = DriveApp.getFileById(targetFileId).getName();
    } else {
      var cleanNewName = newFileName ? newFileName.trim() : ("[Mẫu] " + fileName.replace(/\.[^/.]+$/, ""));
      var finalDriveFile = DriveApp.getFileById(tempDocId);
      finalDriveFile.setName(cleanNewName);
      finalDriveFile.moveTo(templateFolder);
      finalDocId = finalDriveFile.getId();
      finalDocName = cleanNewName;
      tempDocId = null; // Không xóa vì đã giữ làm file mới
    }

    return { success: true, id: finalDocId, name: finalDocName, replacementCount: replacementCount };
  } catch (e) {
    return { success: false, error: "Lỗi tạo phôi mẫu: " + e.message };
  } finally {
    if (tempDocId && targetFileId) {
      try { DriveApp.getFileById(tempDocId).setTrashed(true); } catch (ex) {}
    }
  }
}

function backend_AutoGenerateEmptyTemplate(templateId, templateName) {
  try {
    var systemPrompt =
      "BẠN LÀ TRỢ LÝ THẨM PHÁN SOẠN THẢO VĂN BẢN TỐ TỤNG TÒA ÁN NHÂN DÂN.\n" +
      "Nhiệm vụ: Soạn thảo nội dung biểu mẫu tố tụng: '" + templateName + "' theo mẫu chuẩn TANDTC.\n\n" +
      "YÊU CẦU:\n" +
      "1. Không viết Quốc hiệu, Tiêu ngữ, Tên Tòa án và Chữ ký.\n" +
      "2. Tích hợp placeholder chuẩn: {Đương sự thông báo}, {Đương sự}, {Nội dung thỏa thuận}, {Nội dung vụ án}, {Những vấn đề cần sửa chữa bổ sung}, {Yêu cầu sửa đổi bổ sung}.\n\n" +
      "TRẢ VỀ JSON: {\"symbol\":\"\",\"title\":\"\",\"paragraphs\":[{\"text\":\"\",\"bold\":false,\"italic\":false,\"align\":\"justify\"}]}";

    var rawResult = callGeminiByTier("REASONING", systemPrompt, "Hãy soạn thảo nội dung biểu mẫu: " + templateName, [], 8192, true);
    var parsedAI = extractSafeJSON(rawResult);

    if (!parsedAI.paragraphs || !Array.isArray(parsedAI.paragraphs)) {
      throw new Error("Phản hồi của AI không đúng định dạng mảng đoạn văn bản.");
    }

    var doc = DocumentApp.openById(templateId);
    var body = doc.getBody();
    body.clear();
    body.setMarginLeft(85.04).setMarginRight(56.69).setMarginTop(56.69).setMarginBottom(56.69);

    var headerTable = body.appendTable();
    headerTable.setBorderWidth(0);
    var tr = headerTable.appendTableRow();
    var tdLeft = tr.appendTableCell();
    var tdRight = tr.appendTableCell();

    var pL1 = tdLeft.appendParagraph("TÒA ÁN NHÂN DÂN\n{TÒA ÁN}").setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    pL1.editAsText().setFontFamily("Times New Roman").setFontSize(12).setBold(true);
    tdLeft.appendParagraph("───────────────").setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    var pL2 = tdLeft.appendParagraph("Số: {Số văn bản}/" + new Date().getFullYear() + "/" + (parsedAI.symbol || "TB-TA")).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    pL2.editAsText().setFontFamily("Times New Roman").setFontSize(13).setBold(false);

    var pR1 = tdRight.appendParagraph("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM").setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    pR1.editAsText().setFontFamily("Times New Roman").setFontSize(12).setBold(true);
    var pR2 = tdRight.appendParagraph("Độc lập - Tự do - Hạnh phúc").setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    pR2.editAsText().setFontFamily("Times New Roman").setFontSize(14).setBold(true);
    tdRight.appendParagraph("────────────────────").setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    var pR3 = tdRight.appendParagraph("{ngày ban hành}").setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    pR3.editAsText().setFontFamily("Times New Roman").setFontSize(13).setItalic(true);

    body.appendParagraph("").setSpacingAfter(10);

    var pTitle = body.appendParagraph(parsedAI.title || templateName.toUpperCase()).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    pTitle.editAsText().setFontFamily("Times New Roman").setFontSize(16).setBold(true);
    body.appendParagraph("").setSpacingAfter(10);

    var styleBody = {};
    styleBody[DocumentApp.Attribute.FONT_FAMILY] = "Times New Roman";
    styleBody[DocumentApp.Attribute.FONT_SIZE] = 13.5;
    styleBody[DocumentApp.Attribute.LINE_SPACING] = 1.2;
    styleBody[DocumentApp.Attribute.SPACING_AFTER] = 2;

    parsedAI.paragraphs.forEach(function(p) {
      var para = body.appendParagraph(p.text || "");
      para.setAttributes(styleBody);
      if (p.bold) para.editAsText().setBold(true);
      if (p.italic) para.editAsText().setItalic(true);
      if (p.align === "center") para.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
      else if (p.align === "right") para.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
      else para.setAlignment(DocumentApp.HorizontalAlignment.JUSTIFY);
    });

    body.appendParagraph("").setSpacingAfter(10);

    var footerTable = body.appendTable();
    footerTable.setBorderWidth(0);
    var trF = footerTable.appendTableRow();
    var tdF1 = trF.appendTableCell();
    var tdF2 = trF.appendTableCell();

    var pNhan = tdF1.appendParagraph("Nơi nhận:\n- Như trên;\n- Lưu hồ sơ.").setAlignment(DocumentApp.HorizontalAlignment.LEFT);
    pNhan.editAsText().setFontFamily("Times New Roman").setFontSize(11);
    pNhan.editAsText().setItalic(0, 8, true).setBold(0, 8, true);

    var pKy = tdF2.appendParagraph("THẨM PHÁN\n\n\n\n{THẨM PHÁN}").setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    pKy.editAsText().setFontFamily("Times New Roman").setFontSize(13.5).setBold(true);

    if (body.getNumChildren() > 1 && body.getChild(0).asParagraph().getText() === "") {
      body.removeChild(body.getChild(0));
    }

    doc.saveAndClose();
    return { success: true, count: parsedAI.paragraphs.length };
  } catch (e) {
    return { success: false, error: "Lỗi sinh nội dung biểu mẫu: " + e.message };
  }
}