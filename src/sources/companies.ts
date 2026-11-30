export type AtsKind = 'greenhouse' | 'lever' | 'ashby' | 'workable' | 'teamtailor' | 'recruitee' | 'smartrecruiters' | 'workday' | 'successfactors';

export interface CompanyEntry {
  name: string;
  ats: AtsKind;
  token: string;
}

function gh(name: string, token: string): CompanyEntry {
  return { name, ats: 'greenhouse', token };
}
function lv(name: string, token: string): CompanyEntry {
  return { name, ats: 'lever', token };
}
function tt(name: string, token: string): CompanyEntry {
  return { name, ats: 'teamtailor', token };
}
function wk(name: string, token: string): CompanyEntry {
  return { name, ats: 'workable', token };
}
function as(name: string, token: string): CompanyEntry {
  return { name, ats: 'ashby', token };
}
function wd(name: string, tenant: string, shard: string, site: string): CompanyEntry {
  return { name, ats: 'workday', token: `${tenant}|${shard}|${site}` };
}
function rc(name: string, token: string): CompanyEntry {
  return { name, ats: 'recruitee', token };
}
function sr(name: string, token: string): CompanyEntry {
  return { name, ats: 'smartrecruiters', token };
}
function sf(name: string, token: string): CompanyEntry {
  return { name, ats: 'successfactors', token };
}

/**
 * Default registry — Dutch and European technology companies (plus a few
 * remote-friendly international ones) that expose public Greenhouse, Lever,
 * Ashby, Workable or Teamtailor boards. Tokens below were verified live
 * against the public APIs.
 *
 * Run `jobhopper companies verify` to re-check live, and `jobhopper scan -a`
 * to also pull whole-market remote aggregators (Remotive, RemoteOK) which need
 * no curated list at all. scan() reports individual failures without aborting,
 * so a dead token is visible, not fatal.
 *
 * Market focus is Italy/Spain/Netherlands (see src/market.ts) — scan-time
 * filtering drops everything else, so multinationals below only contribute
 * their IT/ES/NL postings.
 */
export const DEFAULT_COMPANIES: CompanyEntry[] = [
  // Italy/Spain/Netherlands headquartered or heavy — live-verified -----------------------------
  as('Mollie', 'mollie'),
  as('Docebo', 'docebo'),
  as('Satispay', 'satispay'),
  as('Bynder', 'bynder'),
  lv('Job&Talent', 'jobandtalent'),
  gh('Wallapop', 'wallapop'),
  // Italy — from the open ATS dataset (country_iso=IT, live boards, 2026-11-02)
  tt('Accessiway', 'accessiway'),
  tt('Idealista', 'idealista'),
  tt('ISS International', 'issinternational'),
  tt('WeRoad', 'weroad'),
  rc('Byte-code', 'bytecode'),
  // Italy — from the open ATS dataset, live software roles across the big four (2026-11-02)
  as('Kong', 'kong'),
  as('Veliù', 'veliu'),
  as('SurveyMonkey', 'surveymonkey'),
  as('Anyone AI', 'anyone-ai'),
  lv('Sysdig', 'sysdig'),
  lv('Keyloop', 'keyloop'),
  gh('Speechify', 'speechify'),
  gh('Shopfully', 'shopfully'),
  gh('Capco', 'capco'),
  gh('Nozomi Networks', 'nozominetworks'),
  gh('Hudl', 'hudl'),
  gh('Nearform', 'nearform'),
  gh('Ping Identity', 'pingidentity'),
  sr('Sopra Steria', 'SopraSteria1'),
  sr('Devoteam', 'devoteam'),
  sr('Max Mara Fashion Group', 'maxmarafashiongroup'),
  sr('SIA', 'sia'),
  sr('Kanadevia Inova', 'kanadeviainova'),
  sr('Everience', 'EVERIENCE'),
  sr('Stäubli', 'staubligroup'),
  // Italy — SuccessFactors RSS career feeds (verified live, 2026-11-02)
  sf('Intesa Sanpaolo', 'jobs.intesasanpaolo.com'),
  sf('KPMG Italy', 'careers.kpmg.it'),
  sf('Pirelli', 'jobs.pirelli.com'),
  sf('Worldline', 'jobs.worldline.com'),
  sf('msg global', 'careers.msg-global.com'),
  sf('AVL', 'jobs.avl.com'),
  sf('CRIF', 'careers.crif.com'),
  sf('Tenova', 'careers.tenova.com'),
  // Italy — found by the public tracker discovery (fresh Italian role, 2026-10-29)
  as('Docker', 'docker'),
  // Workday — 386 tenants probed, the only one with fresh Italian roles (2026-10-29)
  wd('Ciena', 'ciena', 'wd5', 'Careers'),

  // Netherlands — live-verified --------------------------------------------------------------
  // Vinted's careers site is a custom Next.js front end whose embedded payload is
  // Greenhouse's own: the `__NEXT_DATA__` dataMap keys ARE the board tokens
  // (vinteden/vintedfr/vintedde/vintedes). vinteden is the live board (206 jobs on
  // 2026-11-30); the locales are empty. Found by the careers-URL fingerprint pass.
  gh('Vinted', 'vinteden'),
  gh('Adyen', 'adyen'),
  gh('Bol.com', 'bolcom'),
  gh('MessageBird', 'bird'),
  gh('Optiver', 'optiver'),
  gh('Trustpilot', 'trustpilot'),

  // Europe — live-verified (Germany / France / UK / BENELUX) ----------------------------------
  lv('Spotify', 'spotify'),
  gh('N26', 'n26'),
  gh('Monzo', 'monzo'),
  gh('GoCardless', 'gocardless'),
  gh('Algolia', 'algolia'),
  gh('Doctolib', 'doctolib'),
  gh('Trivago', 'trivago'),
  gh('Remote', 'remote'),
  gh('JetBrains', 'jetbrains'),
  gh('Spryker', 'spryker'),
  gh('GitLab', 'gitlab'),
  gh('Elastic', 'elastic'),
  gh('Contentful', 'contentful'),
  gh('HelloFresh', 'hellofresh'),
  gh('Typeform', 'typeform'),
  gh('Wunderflats', 'wunderflats'),
  gh('Neo4j', 'neo4j'),

  // Remote-friendly international (live-verified) ----------------------------------------------
  gh('Stripe', 'stripe'),
  gh('Datadog', 'datadog'),
  gh('Figma', 'figma'),
  gh('Dropbox', 'dropbox'),
  gh('Duolingo', 'duolingo'),
  gh('Mozilla', 'mozilla'),
  gh('Reddit', 'reddit'),
  gh('Discord', 'discord'),
  gh('Twilio', 'twilio'),
  gh('Cloudflare', 'cloudflare'),
  gh('Vercel', 'vercel'),
  gh('Intercom', 'intercom'),
  gh('Coinbase', 'coinbase'),
  gh('Robinhood', 'robinhood'),
  gh('Airbnb', 'airbnb'),
  gh('Twitch', 'twitch'),
  gh('Fivetran', 'fivetran'),
  gh('Mixpanel', 'mixpanel'),
  gh('MongoDB', 'mongodb'),
  gh('Netlify', 'netlify'),
  gh('Okta', 'okta'),
  gh('PlanetScale', 'planetscale'),
  as('Firecrawl', 'firecrawl'),
  as('OpenAI', 'openai'),
  // Imported from the public careers tracker; each board verified to list NL/IT/ES jobs.
  as('Hopper', 'hopper'),
  gh('Appodeal', 'appodeal'),
  gh('OpenTable', 'opentable'),
  as('Kraken', 'kraken.com'),
  gh('WPP Media', 'wppmedia'),
  as('Jellyfish Digital Group Limited', 'jellyfishcareers'),
  gh('Vonage', 'vonage'),
  lv('Jeeves Inc.', 'tryjeeves'),
  gh('Redwood Software', 'redwoodsoftware'),
  lv('Yuno', 'yuno'),
  lv('Canary Technologies', 'canarytechnologies'),
  gh('Atlas HXM', 'atlasxhm'),
  gh('xAI', 'xai'),
  gh('Revlon Manufacturing & Distribution', 'revlonmanufacturing'),
  gh('Uber Freight', 'uberfreight'),
  lv('Lyra Health, Inc.', 'lyrahealth'),
  lv('Palantir Technologies Inc.', 'palantir'),
  gh('B12', 'b12'),
  as('Maze', 'mazedesign'),
  lv('truv', 'truv'),
  as('Oyster HR, Inc', 'oyster'),
  lv('ContentSquare', 'contentsquare'),
  gh('Affirm', 'affirm'),
  gh('HumanSignal', 'humansignal'),
  gh('Grafana Labs', 'grafanalabs'),
  gh('Diligent Corporation', 'diligentcorporation'),
  as('Luminovo', 'luminovo'),
  as('Onebrief', 'onebrief'),
  gh('Planet Labs PBC', 'planetlabs'),
  gh('NetEase Games', 'neteasegames'),
  gh('Tenstorrent', 'tenstorrent'),
  gh('Revlon Corporate', 'revloncorporate'),
  lv('Welo Global', 'weloglobal'),
  gh('Rithum', 'rithum'),
  as('Tempo Software', 'tempo-io'),
  lv('Foxit', 'foxitsoftware'),
  gh('Convera', 'convera'),
  gh('OKX', 'okx'),
  lv('IDT', 'idt'),
  gh('Tenable, Inc.', 'tenableinc'),
  gh('Quince', 'quince'),
  gh('Geotab', 'geotab'),
  gh('G-P', 'globalizationpartners'),
  as('HappyRobot Inc.', 'happyrobot.ai'),
  gh('Nuitée', 'nuitee'),
  lv('Addition Wealth', 'additionwealth'),
  gh('Zscaler', 'zscaler'),
  as('ICEYE', 'iceye'),
  lv('Unlimit', 'unlimit'),
  gh('Wellhub', 'gympass'),
  as('LemFi', 'lemfi'),
  gh('Anthropic', 'anthropic'),
  lv('Penumbra, Inc.', 'penumbrainc'),
  gh('Foundation Risk Partners', 'foundationriskpartners'),
  lv('ION', 'ion'),
  as('WeTravel', 'wetravel'),
  lv('Adlook', 'adlook'),
  as('Orchard Robotics', 'orchard'),
  as('Polène', 'polene-paris'),
  as('Eleven Labs', 'elevenlabs'),
  as('Sierra', 'sierra'),
  as('Legora', 'legora'),
  gh('Together AI', 'togetherai'),
  lv('Zimperium', 'zimperium'),
  gh('General Atlantic', 'generalatlantic'),
  gh('Impact', 'impact'),
  gh('WorldStrides', 'world4822stri986des'),
  gh('Telnyx', 'telnyx54'),
  lv('Shield AI', 'shieldai'),
  wk('Cleafy', 'cleafy'),
  tt('TLC Worldwide', 'tlcworldwide'),
  tt('THE/STUDIO', 'thestudio.na'),
  tt('North Star Network (NSN)', 'northstarnetwork-1711439398'),
  tt('Teamtailor (own careers)', 'career'),
  wk('Channel Factory', 'channel-factory'),
  wk('Wati', 'wati-dot-i-o'),
  wk('Flosum', 'flosum'),
  wk('Partner One Capital', 'partner-one-capital'),
  wk('GoGlobal', 'goglobal'),
  wk('Decentralized Masters', 'decentralized-masters'),
  wk('Genetec', 'genetec-inc'),
  wk('Omilia Natural Language Solutions', 'omilia-natural-language-solutions-ua-ltd'),
  wk('Cache Ventures', 'cache'),
  wk('Crystalia Glass', 'crystalia-glass'),
  wk('Deep Science Ventures (DSV)', 'deep-science-ventures'),
  wk('Bask Health', 'bask-health-1'),
  wk('Keycafe', 'keycafe'),
  wk('UMAEZ', 'umaez-llc'),
  wk('Control Risks', 'control-risks-6'),
  wk('Laravel', 'laravel'),
  wk('Oppizi', 'oppizi'),
  // Spain/Netherlands breadth — top live software candidates from the 2026-11-02 report
  as('Bjak', 'bjakcareer'),
  sr('T-Systems Iberia', 'T-SystemsIberia'),
  rc('Xebia', 'xebiacareers'),
  gh('Flexport', 'flexport'),
  gh('IMC Trading', 'imc'),
  gh('DKB Code Factory', 'dkbcodefactory'),
  sr('KPN', 'kpn'),
  sr('Inetum Spain', 'inetum2'),
  sr('IFS', 'ifs1'),
  as('CuspAI', 'cuspai'),
  tt('Knowmad Mood', 'knowmadmood'),
  gh('Mozilla', 'mozilla'),
  gh('Affirm', 'affirm'),
  as('Trading 212', 'trading212'),
  gh('New Relic', 'newrelic'),
  gh('Auctane', 'auctane'),
  as('Eye Security', 'eye-security'),
  sr('Miratech', 'miratech1'),
  rc('Dss', 'consultdss'),
  { name: 'NielsenIQ', ats: 'smartrecruiters', token: 'NielsenIQ' },
  // Discovered tenants, batch of 2026-11-30 ------------------------------------------------
  // Derived from the JobHive slices (scripts/import-tenants.py) and screened live: each of
  // these had a posting from the last 3 days when it was checked. 20 per ATS ceiling.
  // workday (20)
  wd('Hitachi', 'hitachi', 'wd1', 'hitachi'),
  wd('Kiongroup', 'kiongroup', 'wd3', 'kiongroup'),
  wd('Abb', 'abb', 'wd3', 'External_Career_Page'),
  wd('Salesforce', 'salesforce', 'wd12', 'external_career_site'),
  wd('Abbott', 'abbott', 'wd5', 'abbottcareers'),
  wd('Thermofisher', 'thermofisher', 'wd5', 'thermofishercareers'),
  wd('Hp (Exteu Ac Careersite)', 'hp', 'wd5', 'exteu-ac-careersite'),
  wd('Novanta', 'novanta', 'wd5', 'novanta-careers'),
  wd('Synnex', 'synnex', 'wd5', 'tdsynnexcareers'),
  wd('Chubbfiresecurity', 'chubbfiresecurity', 'wd3', 'chubbfs'),
  wd('Micron', 'micron', 'wd1', 'external'),
  wd('Generac', 'generac', 'wd5', 'externalcareers'),
  wd('Analogdevices', 'analogdevices', 'wd1', 'external'),
  wd('Carrier', 'carrier', 'wd5', 'jobs'),
  wd('Dowjones', 'dowjones', 'wd1', 'dow_jones_career'),
  wd('Hp', 'hp', 'wd5', 'externalcareersite'),
  wd('Kion Scs', 'kiongroup', 'wd3', 'kion_scs'),
  wd('Vanderlande', 'vanderlande', 'wd3', 'careers'),
  wd('AstraZeneca', 'astrazeneca', 'wd3', 'careers'),
  wd('Jci', 'jci', 'wd5', 'jci'),
  // smartrecruiters (20)
  sr('deloittenetherlands', 'deloittenetherlands'),
  sr('aecom2', 'aecom2'),
  sr('BoschGroup', 'BoschGroup'),
  sr('sgs', 'sgs'),
  sr('tomra', 'tomra'),
  sr('renesaselectronics', 'renesaselectronics'),
  sr('talan', 'talan'),
  sr('Artelia', 'Artelia'),
  sr('BEUMERGroup1', 'BEUMERGroup1'),
  sr('ATEXIS', 'ATEXIS'),
  sr('DeltaElectronics', 'DeltaElectronics'),
  sr('eurofins', 'eurofins'),
  sr('AntonPaar1', 'AntonPaar1'),
  sr('applusidiada1', 'applusidiada1'),
  sr('rotork1', 'rotork1'),
  sr('ColliersInternationalEMEA', 'ColliersInternationalEMEA'),
  sr('deliveryhero', 'deliveryhero'),
  sr('mirantis', 'mirantis'),
  sr('sqli1', 'sqli1'),
  sr('SYNTEGON', 'SYNTEGON'),
  // greenhouse (15)
  gh('celonis', 'celonis'),
  gh('feverup', 'feverup'),
  gh('scopely', 'scopely'),
  gh('jensenhughes', 'jensenhughes'),
  gh('lighthouse', 'lighthouse'),
  gh('catawiki', 'catawiki'),
  gh('spcareers', 'spcareers'),
  gh('moniepoint', 'moniepoint'),
  gh('northpointtechnology', 'northpointtechnology'),
  gh('onetrust', 'onetrust'),
  gh('zyngacareers', 'zyngacareers'),
  gh('andurilindustries', 'andurilindustries'),
  gh('bitpanda', 'bitpanda'),
  gh('doitintl', 'doitintl'),
  gh('sonyinteractiveentertainmentglobal', 'sonyinteractiveentertainmentglobal'),
  // lever (7)
  lv('diamondfoundry', 'diamondfoundry'),
  lv('aleph', 'aleph'),
  lv('storiogroup', 'storiogroup'),
  lv('caseware', 'caseware'),
  lv('ircagroup', 'ircagroup'),
  lv('octoenergy', 'octoenergy'),
  lv('provectus', 'provectus'),
  // ashby (7)
  as('lilt-production', 'lilt-production'),
  as('zuru', 'zuru'),
  as('docplanner', 'docplanner'),
  as('horizon3ai', 'horizon3ai'),
  as('neurons-lab.com', 'neurons-lab.com'),
  as('snowflake', 'snowflake'),
  as('the-exploration-company', 'the-exploration-company'),
];