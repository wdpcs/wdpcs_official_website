import { getCorsHeaders, handleCorsPreflight } from '../_shared/cors.ts';
import { getServiceClient } from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const cors = getCorsHeaders(req);
  if (req.method !== 'GET') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  try {
    const supabase = getServiceClient();
    const { data: rows, error } = await supabase
      .from('dividend_declarations')
      .select(
        'financial_year, declaration_date, distribution_start_date, dividend_percentage, announcement_title, announcement_description, homepage_card_enabled, public_enquiry_enabled, active_import_id'
      )
      .eq('publication_status', 'Published')
      .order('financial_year', { ascending: false });

    if (error) throw error;

    const list = rows || [];
    const enquiryYears = list
      .filter((d) => d.public_enquiry_enabled)
      .map((d) => ({
        financialYear: d.financial_year,
        declarationDate: d.declaration_date,
        distributionStartDate: d.distribution_start_date,
        dividendPercentage: d.dividend_percentage,
        hasPublishedRecords: Boolean(d.active_import_id)
      }));

    const home = list.find((d) => d.homepage_card_enabled) || null;

    return new Response(
      JSON.stringify({
        ok: true,
        enquiryAvailable: enquiryYears.some((y) => y.hasPublishedRecords),
        financialYears: enquiryYears,
        homepageCard: home
          ? {
              enabled: true,
              financialYear: home.financial_year,
              declarationDate: home.declaration_date,
              distributionStartDate: home.distribution_start_date,
              dividendPercentage: home.dividend_percentage,
              title: home.announcement_title,
              description: home.announcement_description
            }
          : { enabled: false }
      }),
      {
        status: 200,
        headers: {
          ...cors,
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=30'
        }
      }
    );
  } catch (err) {
    console.error('[dividend-declaration]', err);
    return new Response(
      JSON.stringify({ ok: false, error: 'Unable to load dividend declaration configuration.' }),
      { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } }
    );
  }
});
