/**
 * WAYANAD DISTRICT POLICE CO-OPERATIVE SOCIETY LTD. NO. W 208
 * Public Dividend Information Centre Client
 *
 * Strictly server-side verified lookup.
 * Never caches, stores in localStorage/sessionStorage, or appends member details to URLs.
 */
(function () {
  'use strict';

  var cfg = window.WDPCS_CMS_CONFIG || {};
  var apiBase = (cfg.apiBaseUrl || '').replace(/\/+$/, '');
  var isConfigured = Boolean(apiBase) && apiBase.indexOf('YOUR_PROJECT_REF') === -1;
  var isSupabaseMode = cfg.mode === 'supabase';

  function getApiHeaders(includeContentType) {
    var h = {};
    if (includeContentType) h['Content-Type'] = 'application/json';
    if (isSupabaseMode && cfg.supabaseAnonKey && cfg.supabaseAnonKey.indexOf('YOUR_SUPABASE') === -1) {
      h['apikey'] = cfg.supabaseAnonKey;
      h['Authorization'] = 'Bearer ' + cfg.supabaseAnonKey;
    }
    return h;
  }

  var form = document.getElementById('dividendSearchForm');
  var fyGroup = document.getElementById('dividendFyGroup');
  var fySelect = document.getElementById('dividendFySelect');
  var nameInput = document.getElementById('dividendMemberName');
  var numberInput = document.getElementById('dividendMemberNumber');
  var challengeBox = document.getElementById('dividendChallengeBox');
  var challengeLabel = document.getElementById('dividendChallengeLabel');
  var challengeAnswerInput = document.getElementById('dividendChallengeAnswer');
  var submitBtn = document.getElementById('dividendSubmitBtn');
  var resetBtn = document.getElementById('dividendResetBtn');
  var statusBox = document.getElementById('dividendStatusBox');
  var matchesCard = document.getElementById('dividendMatchesCard');
  var matchesNote = document.getElementById('dividendMatchesNote');
  var matchesList = document.getElementById('dividendMatchesList');
  var resultCard = document.getElementById('dividendResultCard');
  var searchAgainBtn = document.getElementById('dividendSearchAgainBtn');
  var clearResultBtn = document.getElementById('dividendClearResultBtn');

  if (!form) return;

  var activeChallengeToken = '';
  var isSubmitting = false;

  function formatINR(val) {
    var num = Number(val);
    if (!Number.isFinite(num)) return '₹0.00';
    return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatDateDisplay(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: '2-digit' });
  }

  function showMessage(msg, type) {
    statusBox.textContent = msg;
    statusBox.className = 'dividend-alert ' + (type || 'info');
    statusBox.style.display = 'block';
  }

  function clearMessage() {
    statusBox.textContent = '';
    statusBox.style.display = 'none';
  }

  function clearResult() {
    resultCard.style.display = 'none';
    if (matchesCard) matchesCard.style.display = 'none';
    if (matchesList) matchesList.innerHTML = '';
    document.getElementById('resMemberName').textContent = '';
    document.getElementById('resMemberNumber').textContent = '';
    document.getElementById('resFinancialYear').textContent = '';
    document.getElementById('resDeclaredAmount').textContent = '';
    document.getElementById('resLastUpdatedWrap').style.display = 'none';
    document.getElementById('resLastUpdated').textContent = '';
    var addrWrap = document.getElementById('resAddressWrap');
    var addrEl = document.getElementById('resAddress');
    if (addrWrap) addrWrap.style.display = 'none';
    if (addrEl) addrEl.textContent = '';
  }

  function resetAll() {
    form.reset();
    activeChallengeToken = '';
    challengeBox.style.display = 'none';
    challengeAnswerInput.value = '';
    clearMessage();
    clearResult();
    if (nameInput) nameInput.focus();
  }

  function renderResult(r) {
    if (matchesCard) matchesCard.style.display = 'none';
    document.getElementById('resMemberName').textContent = r.memberName || '';
    document.getElementById('resMemberNumber').textContent = r.memberNumber || '';
    document.getElementById('resFinancialYear').textContent = r.financialYear || '';
    document.getElementById('resDeclaredAmount').textContent = formatINR(r.declaredDividendAmount);
    if (r.lastUpdated) {
      document.getElementById('resLastUpdated').textContent = formatDateDisplay(r.lastUpdated);
      document.getElementById('resLastUpdatedWrap').style.display = 'block';
    } else {
      document.getElementById('resLastUpdatedWrap').style.display = 'none';
    }
    var addrWrap = document.getElementById('resAddressWrap');
    var addrEl = document.getElementById('resAddress');
    if (addrWrap && addrEl) {
      if (r.address) {
        addrEl.textContent = r.address;
        addrWrap.style.display = 'block';
      } else {
        addrWrap.style.display = 'none';
      }
    }
    resultCard.style.display = 'block';
    resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function renderMatches(matches, truncated) {
    if (!matchesCard || !matchesList) return;
    resultCard.style.display = 'none';
    matchesList.innerHTML = '';
    if (matchesNote) {
      matchesNote.textContent = truncated
        ? 'Showing the first 25 matching records. Please select yours below or refine your search with more characters / membership number.'
        : 'Found ' + matches.length + ' matching records. Please select your record below to view your declared dividend.';
    }

    matches.forEach(function (m) {
      var item = document.createElement('div');
      item.className = 'dividend-match-item';

      var info = document.createElement('div');
      info.className = 'dividend-match-info';

      var title = document.createElement('div');
      title.className = 'dividend-match-name';
      title.textContent = m.memberName + ' (Member No: ' + m.memberNumber + ')';
      info.appendChild(title);

      if (m.address) {
        var addr = document.createElement('div');
        addr.className = 'dividend-match-address';
        addr.textContent = m.address;
        info.appendChild(addr);
      }

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary btn-sm';
      btn.textContent = 'View Dividend';
      btn.addEventListener('click', function () {
        renderResult(m);
      });

      item.appendChild(info);
      item.appendChild(btn);
      matchesList.appendChild(item);
    });

    matchesCard.style.display = 'block';
    matchesCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function loadConfig() {
    if (!isConfigured) return;
    try {
      var declUrl = isSupabaseMode ? (apiBase + '/dividend-declaration') : (apiBase + '/api/public/dividend/config');
      var resp = await fetch(declUrl, { headers: getApiHeaders(false), cache: 'no-store' });
      if (!resp.ok) return;
      var data = await resp.json();
      if (!data || !data.ok) return;

      var years = data.financialYears || [];
      if (years.length > 0) {
        fySelect.innerHTML = '';
        years.forEach(function (y) {
          var opt = document.createElement('option');
          opt.value = y.financialYear;
          opt.textContent = y.financialYear;
          fySelect.appendChild(opt);
        });
        fyGroup.style.display = years.length > 1 ? 'flex' : 'flex';
      }

      if (!data.enquiryAvailable) {
        showMessage('Dividend information is currently unavailable. Please contact the Society office for further details.', 'info');
      }
    } catch (_) {
      // Keep graceful static fallback if backend is offline
    }
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (isSubmitting) return;

    clearMessage();
    clearResult();

    var memberName = (nameInput.value || '').trim();
    var memberNumber = (numberInput.value || '').trim();
    var financialYear = (fySelect.value || '').trim();

    if (!memberName && !memberNumber) {
      showMessage('Please enter either your registered member name or membership number.', 'error');
      return;
    }

    if (!isConfigured) {
      showMessage('Dividend information is currently unavailable. Please contact the Society office for further details.', 'info');
      return;
    }

    isSubmitting = true;
    var originalBtnText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Checking Details...';

    try {
      var payload = {
        financialYear: financialYear,
        memberName: memberName,
        memberNumber: memberNumber
      };
      if (activeChallengeToken) {
        payload.challengeToken = activeChallengeToken;
        payload.challengeAnswer = (challengeAnswerInput.value || '').trim();
      }

      var searchUrl = isSupabaseMode ? (apiBase + '/dividend-search') : (apiBase + '/api/public/dividend/search');
      var resp = await fetch(searchUrl, {
        method: 'POST',
        headers: getApiHeaders(true),
        body: JSON.stringify(payload),
        cache: 'no-store'
      });

      var data = null;
      try {
        data = await resp.json();
      } catch (_) {
        data = null;
      }

      if (data && data.challengeRequired) {
        activeChallengeToken = data.challengeToken || '';
        challengeLabel.textContent = data.challengeQuestion || 'Security verification';
        challengeAnswerInput.value = '';
        challengeBox.style.display = 'flex';
        showMessage(data.error || 'Please complete the verification check before searching again.', 'info');
        challengeAnswerInput.focus();
        return;
      }

      if (!resp.ok || !data || !data.ok) {
        var errMsg = (data && data.error) || 'We are unable to retrieve the information at the moment. Please try again later.';
        showMessage(errMsg, resp.status === 503 ? 'info' : 'error');
        return;
      }

      activeChallengeToken = '';
      challengeBox.style.display = 'none';
      challengeAnswerInput.value = '';
      if (data.multiple && Array.isArray(data.matches)) {
        renderMatches(data.matches, Boolean(data.truncated));
      } else {
        renderResult(data.result);
      }
    } catch (_) {
      showMessage('We are unable to retrieve the information at the moment. Please try again later.', 'error');
    } finally {
      isSubmitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = originalBtnText;
    }
  });

  if (resetBtn) resetBtn.addEventListener('click', resetAll);
  if (searchAgainBtn) searchAgainBtn.addEventListener('click', resetAll);
  if (clearResultBtn) clearResultBtn.addEventListener('click', function () {
    clearResult();
    clearMessage();
  });

  loadConfig();
})();
