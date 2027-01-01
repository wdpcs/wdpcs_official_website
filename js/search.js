/**
 * WAYANAD DISTRICT POLICE CO-OPERATIVE SOCIETY LTD. NO. W 208
 * Global Website Search Engine
 */

const SITE_SEARCH_INDEX = [
  // Primary Pages
  {
    title: "Home",
    category: "Main Pages",
    url: "index.html",
    description: "Official institutional website of the Wayanad District Police Co-operative Society Ltd. No. W 208 serving employees of the Kerala Police Department.",
    keywords: "home welcome police society w208 wayanad credit cooperative main"
  },
  {
    title: "About the Society",
    category: "Main Pages",
    url: "about.html",
    description: "Learn about the society's history, scope of membership for Kerala Police personnel, co-operative values, purpose, and governance.",
    keywords: "about who we serve purpose governance managing committee board of directors president vice president secretary rajani k k background registration W 208"
  },
  {
    title: "Services & Financial Products",
    category: "Main Pages",
    url: "services.html",
    description: "Complete overview of deposit schemes and member loan products offered to police personnel.",
    keywords: "services products overview financial credit deposits loans schemes"
  },
  {
    title: "Dividend Information Centre (Member Dividend Enquiry)",
    category: "Member Services",
    url: "dividend.html",
    description: "Check your declared dividend details for the selected financial year using your registered member name and membership number.",
    keywords: "dividend declaration enquiry check dividend information centre financial year 2025 2026"
  },
  {
    title: "Downloads & Application Forms Library",
    category: "Main Pages",
    url: "downloads.html",
    description: "Searchable repository of official prescribed PDF application forms for loans, deposits, education awards, and statements.",
    keywords: "downloads forms library pdf applications forms loan deposit statement"
  },
  {
    title: "Official Photo Gallery",
    category: "Main Pages",
    url: "gallery.html",
    description: "Visual photographic records of society general body meetings, merit awards, committee sessions, and facilities.",
    keywords: "gallery photos images events meetings agm facilities picture archive"
  },
  {
    title: "Society Rooms & Dormitories (Mountain Stay Retreat)",
    category: "Facilities",
    url: "rooms-dormitories.html",
    description: "Accommodation facilities in Wayanad with direct links to Mountain Stay Retreat (rooms.wdpcs.in) for guest rooms, dormitory, and suite room details and online booking.",
    keywords: "rooms dormitories accommodation booking stay lodging guest house police transit mountain stay retrete retreat suite suit room details rooms.wdpcs.in rooms wdpcs in"
  },
  {
    title: "Contact & Enquiries",
    category: "Support",
    url: "contact.html",
    description: "Official address at Kalpetta North, telephone 04936 205940, mobile 8301995940 (WhatsApp), email wdpcs.208@gmail.com, working hours 10:00 AM to 5:00 PM, and direct enquiry submission.",
    keywords: "contact enquiry address telephone phone 04936205940 mobile 8301995940 whatsapp email wdpcs.208@gmail.com kalpetta north wayanad 673122 helpdesk office hours timings google maps location map directions gps route navigation"
  },
  {
    title: "Official Bank Account & UPI Payment Details",
    category: "Banking & Payments",
    url: "contact.html",
    description: "Official society account details for sending money via UPI (wynddpc@sbi) and direct bank transfer via SBI (Kainatty Branch, A/C: 33175259937, IFSC: SBIN0003035) or Kerala Bank (Kalpetta Main, A/C: 171412002000112, IFSC: KSBK0001714).",
    keywords: "bank account upi send money payment transfer neft rtgs imps sbi sbin0003035 33175259937 kerala bank ksbk0001714 171412002000112 wynddpc@sbi phonepe google pay gpay paytm bhim cred"
  },

  // Deposit Products
  {
    title: "Savings Deposit Scheme",
    category: "Deposits",
    url: "services.html#deposits",
    description: "Flexible savings deposit scheme facilitating liquid thrift, daily minimum balance interest credit, and convenient counter facilities.",
    keywords: "savings deposit thrift account liquidity interest passbook balance withdrawal"
  },
  {
    title: "Recurring Deposit Scheme (RD)",
    category: "Deposits",
    url: "services.html#deposits",
    description: "Disciplined monthly savings plan enabling members to accumulate a substantial lump-sum with cumulative returns.",
    keywords: "recurring deposit rd monthly contribution cumulative interest savings"
  },
  {
    title: "Fixed Deposit Scheme (FD)",
    category: "Deposits",
    url: "services.html#deposits",
    description: "Guaranteed term investment offering security and competitive yield with flexible tenure options and deposit loan facility.",
    keywords: "fixed deposit fd term deposit guaranteed interest investment tenure deposit loan"
  },
  // Monthly & Group Schemes
  {
    title: "Monthly Savings Scheme (MSS)",
    category: "Schemes",
    url: "services.html#schemes",
    description: "Structured monthly thrift plan formulated around police department salary schedules with up to 90% advance facility and completion bonus.",
    keywords: "monthly savings scheme mss instalment bonus thrift police salary advance"
  },
  {
    title: "Group Deposit Scheme (GDS)",
    category: "Schemes",
    url: "services.html#schemes",
    description: "Collective co-operative deposit mechanism facilitating mutual thrift and monthly credit access with dividend distribution among member personnel.",
    keywords: "group deposit scheme gds collective mutual co-operative savings pool draw advance discount dividend"
  },

  // Member Loan Products
  {
    title: "Emergency Loan",
    category: "Loans",
    url: "services.html#loans",
    description: "Expedited credit facility up to ₹1,00,000.00 at 10% interest for 12 months (Non-EMI) for urgent personal or medical contingencies.",
    keywords: "emergency loan 100000 1 lakh 10% 12 months non-emi medical urgent immediate cash advance credit"
  },
  {
    title: "Hire Purchase Loan",
    category: "Loans",
    url: "services.html#loans",
    description: "Asset purchase loan up to ₹2,00,000.00 at 10% interest for up to 48 months (Non-EMI) for household appliances, consumer electronics, and vehicles.",
    keywords: "hire purchase loan hp 200000 2 lakhs 10% 48 months non-emi durable appliance electronics computer vehicle two wheeler"
  },
  {
    title: "Medium Term Loan",
    category: "Loans",
    url: "services.html#loans",
    description: "High-limit credit facility up to ₹20,00,000.00 at 10% interest for up to 120 months (EMI) for home renovation, education, and domestic commitments.",
    keywords: "medium term loan mtl 2000000 20 lakhs 10% 120 months emi personal borrowing renovation education finance"
  },
  {
    title: "Festival Loan",
    category: "Loans",
    url: "services.html#loans",
    description: "Seasonal advance up to ₹20,000.00 at 9% interest for 5 months (Non-EMI) ahead of major state festivals (Onam, Vishu, Bakrid, Christmas).",
    keywords: "festival loan 20000 9% 5 months non-emi seasonal advance onam vishu bakrid christmas celebration"
  },
  {
    title: "Deposit Loan",
    category: "Loans",
    url: "services.html#loans",
    description: "Immediate credit facility up to 90% against existing Fixed or Recurring Deposits without premature liquidation.",
    keywords: "deposit loan loan against fd rd lien pledge collateral instant advance 90%"
  },

  // Application Forms
  {
    title: "Emergency Loan Application Form",
    category: "Downloads",
    url: "downloads.html?category=loan",
    description: "Prescribed PDF application form for emergency credit assistance from the society.",
    keywords: "emergency loan application form pdf download apply"
  },
  {
    title: "Hire Purchase Loan Application Form",
    category: "Downloads",
    url: "downloads.html?category=loan",
    description: "Official form for consumer durable and vehicle hire purchase financing.",
    keywords: "hire purchase loan application form pdf download apply durables"
  },
  {
    title: "Medium Term Loan Application Form",
    category: "Downloads",
    url: "downloads.html?category=loan",
    description: "Official application form for medium-term credit assistance.",
    keywords: "medium term loan application form pdf download mtl apply"
  },
  {
    title: "Festival Loan Application Form",
    category: "Downloads",
    url: "downloads.html?category=loan",
    description: "Official form for seasonal festival advance credit.",
    keywords: "festival loan application form pdf download onam vishu"
  },
  {
    title: "Deposit Loan Application Form",
    category: "Downloads",
    url: "downloads.html?category=loan",
    description: "Official form to apply for credit against pledged Fixed or Recurring Deposits.",
    keywords: "deposit loan application form pdf download lien pledge"
  },
  {
    title: "Savings Deposit Account Opening Form",
    category: "Downloads",
    url: "downloads.html?category=deposit",
    description: "Application form for opening a savings deposit account with the society.",
    keywords: "savings deposit application form pdf download account opening"
  },
  {
    title: "Recurring Deposit Application Form",
    category: "Downloads",
    url: "downloads.html?category=deposit",
    description: "Form for enrolling in monthly recurring deposit savings plans.",
    keywords: "recurring deposit application form pdf download rd opening"
  },
  {
    title: "Fixed Deposit Application Form",
    category: "Downloads",
    url: "downloads.html?category=deposit",
    description: "Official placement mandate for lump-sum term deposit investments.",
    keywords: "fixed deposit application form pdf download fd term"
  },
  {
    title: "Education Award for Children Application Form",
    category: "Downloads",
    url: "downloads.html?category=other",
    description: "Application form for claiming merit cash awards for academic distinctions achieved by children of society members.",
    keywords: "education award children scholarship merit sslc plus two degree cash award"
  },
  {
    title: "Application for Loan Statement",
    category: "Downloads",
    url: "downloads.html?category=other",
    description: "Requisition form for obtaining certified loan ledgers, outstanding balance certificates, and interest tax statements.",
    keywords: "loan statement certificate ledger balance tax clearance requisition"
  },
  // Santhwanam Welfare Scheme
  {
    title: "Santhwanam Welfare Scheme",
    category: "Member Welfare",
    url: "santhwanam.html",
    description: "A welfare initiative operated by Wayanad District Police Co-operative Society Ltd. No. W 208 with a one-time lifetime premium of ₹500 providing eligible medical treatment assistance and death benefits.",
    keywords: "santhwanam welfare scheme medical treatment assistance aid death benefit lifetime premium 500 family support claimant"
  },
  {
    title: "Santhwanam Welfare Scheme Application Form",
    category: "Downloads",
    url: "downloads.html?category=santhwanam#santhwanam-enrolment-form",
    description: "For enrolment in the Santhwanam Welfare Scheme (Welfare Scheme – Santhwanam category).",
    keywords: "santhwanam application form enrolment lifetime premium 500 welfare scheme download"
  },
  {
    title: "Santhwanam Request for Treatment Aid",
    category: "Downloads",
    url: "downloads.html?category=santhwanam#santhwanam-claim-form",
    description: "Official application form for requesting eligible medical treatment assistance under the Santhwanam Welfare Scheme (no application form is required for death benefit claims).",
    keywords: "santhwanam request treatment aid medical assistance welfare claim download"
  },

  // Supporting Pages & FAQs
  {
    title: "Photo Gallery & Archives",
    category: "About Society",
    url: "gallery.html",
    description: "Visual archive documenting building inaugurations, Care Home 2018 (Rebuild Kerala) house handovers, General Body meetings, and member events.",
    keywords: "gallery photos album images building inauguration care home 2018 care home rebuild kerala flood relief house handover president sunny joseph joint registrar ck saseendran mla kalpetta"
  },
  {
    title: "Notices & Circulars",
    category: "Member Services",
    url: "notices.html",
    description: "Official notices, administrative circulars, schedule announcements, and holiday notices issued by the Society.",
    keywords: "notices circulars announcements circular updates schedule meetings"
  },
  {
    title: "Frequently Asked Questions (FAQ)",
    category: "Support",
    url: "faq.html",
    description: "Answers to common questions regarding society eligibility, deposit procedures, loan applications, and dormitory booking.",
    keywords: "faq frequently asked questions help answers guidance how to apply"
  },
  {
    title: "Privacy Policy",
    category: "Legal & Accessibility",
    url: "privacy-policy.html",
    description: "Official policy on member confidentiality, data handling, and online enquiry privacy standards.",
    keywords: "privacy policy data protection confidentiality personal information"
  },
  {
    title: "Terms & Conditions",
    category: "Legal & Accessibility",
    url: "terms.html",
    description: "Institutional terms governing website usage, document downloads, and governing co-operative regulations.",
    keywords: "terms conditions rules regulations legal agreement website usage"
  },
  {
    title: "Website Disclaimer",
    category: "Legal & Accessibility",
    url: "disclaimer.html",
    description: "Statutory declarations and clarifications regarding website content and financial placeholders.",
    keywords: "disclaimer legal notice statutory declaration financial terms"
  },
  {
    title: "Accessibility Statement",
    category: "Legal & Accessibility",
    url: "accessibility.html",
    description: "Our institutional commitment to inclusive web design, screen-reader compatibility, keyboard access, and accessibility feedback.",
    keywords: "accessibility statement wcag font resize contrast screen reader feedback"
  }
];

document.addEventListener('DOMContentLoaded', () => {
  const searchInput = document.getElementById('globalSearchInput');
  const searchForm = document.getElementById('globalSearchForm');
  const resultsContainer = document.getElementById('searchResultsContainer');
  const resultsCount = document.getElementById('searchResultsCount');
  const searchKeywordDisplay = document.getElementById('searchKeywordDisplay');
  const noResultsState = document.getElementById('searchNoResultsState');

  function performSearch(query) {
    if (!query) {
      if (resultsCount) resultsCount.textContent = 'Please enter a search term above.';
      if (resultsContainer) resultsContainer.innerHTML = '';
      if (noResultsState) noResultsState.style.display = 'none';
      return;
    }

    const cleanQuery = query.toLowerCase().trim();
    if (searchKeywordDisplay) searchKeywordDisplay.textContent = `"${query}"`;

    const terms = cleanQuery.split(/\s+/).filter(t => t.length > 1);

    const matches = SITE_SEARCH_INDEX.filter(item => {
      const fullText = `${item.title} ${item.category} ${item.description} ${item.keywords}`.toLowerCase();

      // Exact title match gets top priority
      if (item.title.toLowerCase().includes(cleanQuery)) return true;

      // Check if all or any term matches
      return terms.some(term => fullText.includes(term));
    });

    // Sort: exact matches first
    matches.sort((a, b) => {
      const aTitle = a.title.toLowerCase().includes(cleanQuery);
      const bTitle = b.title.toLowerCase().includes(cleanQuery);
      if (aTitle && !bTitle) return -1;
      if (!aTitle && bTitle) return 1;
      return 0;
    });

    displayResults(matches, cleanQuery);
  }

  function displayResults(results, query) {
    if (!resultsContainer) return;

    resultsContainer.innerHTML = '';

    if (results.length === 0) {
      if (resultsCount) resultsCount.textContent = '0 results found';
      if (noResultsState) noResultsState.style.display = 'block';
      return;
    }

    if (noResultsState) noResultsState.style.display = 'none';
    if (resultsCount) {
      resultsCount.textContent = `${results.length} result${results.length === 1 ? '' : 's'} found`;
    }

    results.forEach(result => {
      const card = document.createElement('article');
      card.className = 'search-result-card';
      card.innerHTML = `
        <span class="search-result-cat">${result.category}</span>
        <h2 class="search-result-title">
          <a href="${result.url}">${result.title}</a>
        </h2>
        <p class="search-result-excerpt">${result.description}</p>
        <a href="${result.url}" class="btn btn-secondary btn-sm" style="display:inline-flex; align-items:center; gap:4px;">
          <span>View / Open</span>
          <svg style="width:14px; height:14px; fill:currentColor;" viewBox="0 0 24 24"><path d="M5 13h11.86l-5.43 5.43 1.42 1.42L21.14 12l-8.29-7.85-1.42 1.42L16.86 11H5v2z"/></svg>
        </a>
      `;
      resultsContainer.appendChild(card);
    });
  }

  // Handle URL parameters on search.html
  const urlParams = new URLSearchParams(window.location.search);
  const queryParam = urlParams.get('q');
  if (queryParam) {
    if (searchInput) searchInput.value = queryParam;
    performSearch(queryParam);
  }

  if (searchForm) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = searchInput ? searchInput.value.trim() : '';
      if (val) {
        // Update URL
        const newUrl = `${window.location.pathname}?q=${encodeURIComponent(val)}`;
        window.history.replaceState({ path: newUrl }, '', newUrl);
        performSearch(val);
      }
    });
  }

  if (searchInput) {
    let debounceTimer;
    searchInput.addEventListener('input', (e) => {
      clearTimeout(debounceTimer);
      const val = e.target.value.trim();
      debounceTimer = setTimeout(() => {
        if (val.length >= 2) {
          performSearch(val);
        } else if (val.length === 0) {
          performSearch('');
        }
      }, 120);
    });
  }
});
