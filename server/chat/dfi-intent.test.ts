import { describe, expect, test } from "bun:test";
import { detectDfiIntent } from "./dfi-intent.js";

// The classifier decides whether the DEFAULT tier keeps the money read, so both
// directions are load-bearing: a miss drops the money read from the one question
// where it IS the answer, and a false positive spends the brief's word budget on
// affordability for a question that never asked about money.

describe("detectDfiIntent — fires", () => {
  const positives: Array<[string, string]> = [
    ["BID counterpart", "Which BID window fits a health pilot in Ecuador?"],
    ["IDB acronym", "Can IDB co-finance this?"],
    ["CAF acronym", "Is CAF the right lender here?"],
    ["GCF acronym", "Does GCF have a window for this?"],
    ["FONPLATA acronym", "Can FONPLATA co-finance the Andean facility?"],
    ["IFC acronym", "Would IFC take the private tranche?"],
    ["WBG acronym", "Does WBG have an instrument for this pipeline?"],
    ["MIGA acronym", "Could MIGA wrap the political risk here?"],
    ["World Bank", "What would the World Bank ask of the counterpart?"],
    ["Banco Mundial", "Hay ventana del Banco Mundial para este piloto?"],
    // The spelled-out DFI names: the formal register a ministry or country
    // office writes in carries no acronym, and it must fire all the same.
    ["BID spelled out es", "¿Qué pediría el Banco Interamericano de Desarrollo como contraparte?"],
    ["BID spelled out short", "¿El banco interamericano cofinanciaría esto?"],
    ["IDB spelled out en", "Is there an Inter-American Development Bank window for this pilot?"],
    ["BID spelled out pt", "O Banco Interamericano de Desenvolvimento pode cofinanciar este piloto?"],
    ["GCF spelled out es del", "¿Aplica una ventana del Fondo Verde del Clima para adaptación?"],
    ["GCF spelled out es para", "¿El Fondo Verde para el Clima financia esto en Honduras?"],
    ["GCF spelled out en", "Is there a Green Climate Fund window for adaptation pilots?"],
    ["GCF spelled out pt", "O Fundo Verde para o Clima tem janela para este piloto?"],
    ["IFC spelled out es", "¿La Corporación Financiera Internacional tomaría el tramo privado?"],
    ["IFC spelled out es no accents", "La corporacion financiera internacional tomaria el tramo privado?"],
    ["IFC spelled out en", "Would the International Finance Corporation take the private tranche?"],
    ["IFC spelled out pt", "A Corporação Financeira Internacional tomaria a tranche privada?"],
    ["CAF spelled out", "¿Qué exigiría la Corporación Andina de Fomento aquí?"],
    ["CAF proper name", "El banco de desarrollo de América Latina podría entrar?"],
    ["Fonplata mixed case", "¿Fonplata tiene ventana para la cuenca del Plata?"],
    ["capex", "What is the capex for the Uruguayan tax pilot?"],
    ["opex", "Annual opex for a rural broadband build"],
    ["bankable es", "¿Cuál es el piloto más bancable en Paraguay?"],
    ["bankability en", "Assess the bankability of this design"],
    ["bancável pt", "Qual é o piloto mais bancável no Paraguai?"],
    ["comité de inversión", "Necesito material para el comité de inversión del mes próximo"],
    ["comitê de investimento pt", "Preciso de material para o comitê de investimento do próximo mês"],
    ["investment committee", "Prepare this for the investment committee"],
    ["financial close", "Which pilots reach financial close in 12 months?"],
    ["cierre financiero", "¿Qué pilotos llegan a cierre financiero este año?"],
    ["fechamento financeiro pt", "Quais pilotos chegam ao fechamento financeiro em 12 meses?"],
    ["ticket", "What ticket size can this absorb?"],
    ["ticket es", "¿Qué ticket puede absorber este proyecto de transmisión?"],
    ["ticket pt", "Qual ticket este piloto de saneamento aguenta?"],
    ["tenor", "What tenor would this need?"],
    ["bancabilidad es", "Evaluá la bancabilidad de este diseño de transmisión"],
    ["bancáveis pt plural", "Quais são os pilotos mais bancáveis da carteira?"],
    ["US$ amount", "Three pilots under US$5M, please"],
    ["USD token", "Anything below 5 USD million?"],
    ["dollar sign amount", "Un piloto de $120 millones para transmisión eléctrica"],
    ["millones de dólares", "Un piloto de 20 millones de dólares en los Andes"],
    ["milhões pt", "Um piloto de 20 milhões de dólares nos Andes"],
    ["millions shorthand", "A 20M facility for Andean data infrastructure"],
    ["reais", "Um projeto de R$300 mil no Brasil"],
    // The allocator persona: the reader naming their own role is decisive even
    // when the question itself is a policy comparison (iter2 critique flagged
    // exactly this shape 8 times as missing_dfi_lens).
    ["allocator persona en", "As a capital allocator, compare water stress exposure across the Andean countries"],
    ["allocator harness form", "PERSONA=allocator. Compara la deuda del canal de Panamá con la de Suez"],
    ["asignador es", "Soy asignadora de capital y necesito el estado real del agua en Monterrey"],
    ["alocador pt", "Sou alocador de capital e preciso comparar saneamento no Cone Sul"],
    // Counterpart vocabulary, in its financing collocations only.
    ["contrapartida es", "¿Qué contrapartida exige la ventana climática para Bolivia?"],
    ["contrapartida pt", "Qual contrapartida o projeto florestal exige do tesouro?"],
    ["counterpart funding en", "What counterpart funding would the ministry owe on this?"],
    ["counterpart obligation en", "Spell out the counterpart obligations for the sanitation build"],
    ["obligación de contraparte es", "¿Cuál es la obligación de contraparte del ministerio aquí?"],
    ["contraparte local es", "¿Quién actúa como contraparte local del programa de agua?"],
    // Remount widening: named financing instruments and money flows that carry
    // no DFI acronym and no currency amount, the gov climate-finance shapes the
    // remount critique maj-flagged as missing_dfi_lens.
    ["blended finance en", "Is there a blended finance vehicle for adaptation in Central America?"],
    ["financiamiento combinado es", "Estoy estructurando un vehículo de financiamiento combinado para adaptación"],
    ["financiamento misto pt", "Existe financiamento misto para adaptação climática no Nordeste?"],
    ["primera pérdida es", "¿Qué instrumentos de primera pérdida se han usado en la región?"],
    ["first loss en", "Which first-loss tranches worked in LATAM?"],
    ["apalancamiento es", "¿Qué ratio de apalancamiento de capital privado lograron realmente?"],
    ["alavancagem pt", "Qual alavancagem de capital privado esses veículos conseguiram?"],
    ["bonos verdes es", "¿Cuáles países tienen marco operativo para emitir bonos verdes soberanos?"],
    ["green bond en", "Does Chile's green bond framework cover sovereign issuance?"],
    ["títulos verdes pt", "Quais estados podem emitir títulos verdes?"],
    ["sustainability-linked en", "Which sustainability-linked frameworks exist for sovereigns?"],
    ["SLB uppercase", "Can Uruguay reopen its SLB at better terms?"],
    ["bonos con etiqueta es", "CFE y Pemex emiten bonos con etiqueta ESG, ¿qué controversias hay?"],
    ["canje deuda es", "¿Cuál es el estado real del canje deuda-por-naturaleza de Ecuador?"],
    ["debt-for-nature en", "How did the debt-for-nature swap perform in Belize?"],
    ["conversão de dívida pt", "A conversão de dívida por natureza funcionou no Equador?"],
    ["financiamiento climático es", "Del financiamiento climático aprobado, ¿cuánto está efectivamente desembolsado?"],
    ["climate finance en", "How much approved climate finance actually reached disbursement?"],
    ["financiamento climático pt", "Quanto do financiamento climático aprovado foi desembolsado?"],
    ["desembolso alone es", "¿Cuánto está desembolsado versus solo comprometido en Honduras?"],
    ["MDB pipeline en", "What does the MDB pipeline for water in Peru look like?"],
    ["DFI acronym en", "Which DFI has an active window for sanitation here?"],
    ["BNDES acronym", "Qual o papel do BNDES nas garantias do projeto?"],
    ["garantia parcial pt", "A garantia parcial cobre o risco cambial do projeto?"],
    ["Eco Invest name", "O programa Eco Invest cobre hedge cambial para adaptação?"],
    ["memo de inversión es", "Esto va a un memo de inversión, necesito citas verificables"],
    ["IC memo en", "Put this into an IC memo format with dated sources"],
    ["IC uppercase persona", "I sit on the IC of a climate fund. Rank these three markets."],
    ["portafolio de infraestructura es", "Evaluamos riesgo hídrico para un portafolio de infraestructura logística regional"],
    ["investment portfolio en", "How exposed is our investment portfolio to Andean water stress?"],
    ["gestora de fondos es", "Soy gestora de fondos y necesito el estado real del saneamiento en el Cono Sur"],
    ["fund manager en", "As a fund manager, what is the real state of Chile's pension reform?"],
    // Widening: the remaining true money shapes the production
    // remeasure majority-flagged as missing_dfi_lens while the classifier
    // stayed quiet. Each family is a shaped collocation, precision first.
    ["debt-to-GDP en", "Benchmark our debt-to-GDP trajectory against Uruguay and Panama"],
    ["deuda/PIB es", "¿Qué proyecciones de deuda/PIB a 2028 son creíbles para Argentina?"],
    ["deuda sobre PIB es", "La deuda sobre el PIB de Bolivia, ¿a dónde va con este déficit?"],
    ["dívida/PIB pt", "Qual a trajetória crível da dívida/PIB do Brasil até 2028?"],
    ["ancla fiscal es", "Si Argentina mantiene el ancla fiscal actual, ¿qué pasa con el perfil de vencimientos?"],
    ["âncora fiscal pt", "A âncora fiscal do arcabouço aguenta as metas de resultado primário?"],
    ["fiscal anchor en", "Does the fiscal anchor hold under these spending pressures?"],
    ["trayectoria de deuda es", "Compará la trayectoria de la deuda de Costa Rica con la de Panamá"],
    ["debt trajectory en", "How credible is Costa Rica's debt trajectory after the upgrade?"],
    ["interest burden en", "Compare the interest burden across the three upgraded sovereigns"],
    ["cobertura cambiaria es", "¿Qué coberturas cambiarias son realmente líquidas en cada mercado?"],
    ["cobertura cambial pt", "Existe cobertura cambial líquida para o real fora do mercado futuro?"],
    ["fx hedging en", "What fx hedging is actually liquid for the Colombian peso?"],
    ["currency hedging en", "Is currency hedging for a dollar fund viable in Argentina?"],
    ["hedge cambial pt", "O programa cobre hedge cambial para projetos de adaptação?"],
    ["hidrógeno verde + financiamiento es", "Para hidrógeno verde, ¿qué proyectos tienen financiamiento cerrado versus solo un MOU?"],
    ["green hydrogen + investment en", "Which green hydrogen projects reached a final investment decision in Chile?"],
    ["hidrogênio verde + capex pt", "Qual o capex real dos projetos de hidrogênio verde no Ceará?"],
    ["PPA uppercase", "Rank these markets on renewable PPA bankability"],
    ["offtaker en", "How solid is the offtaker credit behind those contracts?"],
  ];
  for (const [label, q] of positives) {
    test(label, () => {
      const r = detectDfiIntent(q);
      expect(r.dfi).toBe(true);
      expect(r.signals.length).toBeGreaterThan(0);
    });
  }

  test("reports WHICH signals matched, so a failure is diagnosable", () => {
    const r = detectDfiIntent("Does BID have a window at US$4.8M for this bankable pilot?");
    expect(r.signals).toContain("institution");
    expect(r.signals).toContain("currency_amount");
    expect(r.signals).toContain("committee_term");
  });

  test("the pt investment-committee register is diagnosable too, not just es/en", () => {
    const r = detectDfiIntent("O comitê de investimento avalia um ticket de R$300 mil");
    expect(r.signals).toContain("committee_term");
    expect(r.signals).toContain("currency_amount");
  });

  test("a spelled-out institution classifies as institution, not vocabulary", () => {
    expect(detectDfiIntent("¿Qué pediría el Banco Interamericano de Desarrollo?").signals).toContain("institution");
    expect(detectDfiIntent("What would the World Bank ask?").signals).toContain("institution");
  });

  test("the allocator persona classifies under its own signal, so telemetry can split it out", () => {
    const r = detectDfiIntent("As a capital allocator, where is the water stress worst?");
    expect(r.signals).toContain("allocator_persona");
    expect(r.signals).not.toContain("committee_term");
  });

  test("named instruments classify as financing_instrument, split from vocabulary and orgs", () => {
    const r = detectDfiIntent("¿Qué instrumentos de primera pérdida usaron para bonos verdes soberanos?");
    expect(r.signals).toContain("financing_instrument");
    expect(r.signals).not.toContain("institution");
    expect(r.signals).not.toContain("committee_term");
  });

  test("Q4 blended-finance shape: institution + instrument + leverage all fire together", () => {
    const r = detectDfiIntent(
      "Estoy estructurando un vehículo de financiamiento combinado para adaptación climática. " +
        "¿Qué instrumentos de primera pérdida han usado BID Lab o CAF y qué ratio de apalancamiento lograron?",
    );
    expect(r.dfi).toBe(true);
    expect(r.signals).toContain("institution"); // BID, CAF
    expect(r.signals).toContain("financing_instrument"); // financiamiento combinado, primera pérdida, apalancamiento
  });

  test("the families carry their own signal names, so telemetry can split them", () => {
    expect(detectDfiIntent("Benchmark our debt-to-GDP trajectory and interest burden").signals).toContain(
      "debt_benchmark",
    );
    expect(detectDfiIntent("¿Qué coberturas cambiarias son líquidas para un fondo en dólares?").signals).toContain(
      "fx_hedging",
    );
    const h2 = detectDfiIntent("¿Qué proyectos de hidrógeno verde tienen financiamiento cerrado?");
    expect(h2.signals).toContain("green_hydrogen_finance");
    // The paired trigger never fires on the topic alone.
    expect(detectDfiIntent("¿Cuál es el potencial técnico del hidrógeno verde en Uruguay?").signals).not.toContain(
      "green_hydrogen_finance",
    );
  });

  test("PPA and offtake classify as financing_instrument", () => {
    const r = detectDfiIntent("Rank Colombia and Peru on renewable PPA terms and offtaker credit");
    expect(r.signals).toContain("financing_instrument");
  });
});

test("capacity pipeline announced-vs-financed / BESS fires (post-or-raised2)", () => {
    const r = detectDfiIntent(
      "Compárame el pipeline de almacenamiento en baterías de Chile, México y Colombia a 2030 — capacidad anunciada vs financiada vs en construcción.",
    );
    expect(r.dfi).toBe(true);
    expect(r.signals).toContain("capacity_pipeline_finance");
    expect(detectDfiIntent("What does the battery storage pipeline look like for BESS capacity?").signals).toContain(
      "capacity_pipeline_finance",
    );
    // Bare batteries / pipeline stay quiet.
    expect(detectDfiIntent("¿Cuántas baterías residenciales hay en Santiago?").dfi).toBe(false);
    expect(detectDfiIntent("El pipeline de proyectos de educación rural creció").dfi).toBe(false);
  });

describe("detectDfiIntent — stays quiet", () => {
  const negatives: Array<[string, string]> = [
    ["plain pillar question", "¿Cómo está Paraguay en educación?"],
    ["indicator percentage", "Broadband penetration is 42% in Peru, is that improving?"],
    // The reason DFI_ORG_RE is case-SENSITIVE: lowercase "bid" is an English verb
    // and "bidding" is procurement vocabulary, both of which would otherwise drag
    // the money read into every procurement question.
    ["english verb bid", "How does the bidding process work for public tenders?"],
    ["bid lowercase", "Suppliers bid for the contract each year"],
    // Same case-sensitivity guard for the newer acronyms: lowercase "miga" is
    // the Spanish word for bread crumb, not the political-risk insurer.
    ["miga lowercase es", "No quedó ni una miga de ese presupuesto en el ministerio"],
    // A spaced lowercase "m" is metres, not millions: DFI_MONEY_M_RE demands
    // an attached uppercase M on purpose.
    ["metres not millions", "La torre de transmisión mide 40 m de altura"],
    ["a bare year", "What changed in 2024?"],
    ["a bare count", "How many countries have an AI law?"],
    ["index score", "Colombia scores 61 on the composite index"],
    // Ordinary "banco"/"fondo" mentions must not drag the money read in: only
    // the multi-word proper names of the DFIs themselves fire.
    ["central bank", "¿Qué dice el Banco Central sobre la inflación?"],
    ["generic fund", "¿Existe un fondo verde nacional para reforestación?"],
    ["pension funds", "¿Cómo regulan los fondos de pensiones la inversión extranjera?"],
    // Bare "contraparte"/"counterpart" is diplomatic register, not financing:
    // only the financing collocations (contrapartida, counterpart funding,
    // obligación de contraparte…) may drag the money subsection in.
    ["diplomatic contraparte es", "El canciller se reunió con su contraparte brasileña en Brasilia"],
    ["diplomatic counterpart en", "The minister discussed migration with her Mexican counterpart"],
    // The remount widening is collocation-shaped, not bare nouns: each of these
    // shares a word with a financing cue and must stay quiet.
    ["fondo verde nacional", "¿Existe un fondo verde nacional para reforestación en Bolivia?"],
    ["finanzas públicas", "¿Cómo van las finanzas públicas de Bolivia este año?"],
    ["garantía de calidad", "¿Qué garantía de calidad tiene el dato de deforestación?"],
    ["portafolio de políticas", "El portafolio de políticas sociales del ministerio creció en 2024"],
    ["cartera ministerial", "¿Quién encabeza la cartera de Salud del Ecuador?"],
    ["bare leilão pt", "Quando é o leilão de espectro 5G no Brasil?"],
    ["bare concesión es", "¿Cómo va la concesión de la ruta del sur?"],
    ["desembarco is not desembolso", "El desembarco de la misión técnica en Lima fue en marzo"],
    ["ic lowercase", "el circuito usa un ic de bajo costo"],
    ["slb lowercase", "o token slb aparece no log do sistema"],
    ["memo without inversión", "Mándame un memo de la reunión con el gremio"],
    // The widening stays collocation-shaped. Bare "deuda"/"cobertura"/
    // "benchmark" and the hydrogen TOPIC without money vocabulary must all
    // stay quiet, and so must the process questions the critics over-flag
    // (open data, pension implementation, migration, data residency).
    ["bare deuda es", "¿La deuda del ministerio con los proveedores afecta la ejecución?"],
    ["cobertura de vacunación", "¿Cómo evolucionó la cobertura de vacunación infantil en Bolivia?"],
    ["cobertura de banda ancha", "¿Qué cobertura de banda ancha rural tiene Colombia?"],
    ["benchmark without debt", "Benchmark the education outcomes of Chile against the OECD"],
    ["hydrogen topic alone", "¿Cuál es el potencial técnico del hidrógeno verde en Uruguay?"],
    ["ppa lowercase", "a sigla ppa aparece no plano plurianual do governo"],
    ["open-data mandate Q12", "República Dominicana quiere una ley de datos abiertos con mandato de publicación. ¿Qué modelos de la región tienen mejor cumplimiento medido en la práctica, no solo en el papel?"],
    ["pension process Q28", "Reforma de pensiones en Chile: ¿cuál es el estado real de implementación del nuevo componente y qué proyecciones de tasa de reemplazo vienen de fuentes independientes?"],
    ["migration Q29", "Flujos migratorios por el Darién: ¿qué muestran los datos de los últimos seis meses y cómo cambió la composición por nacionalidad?"],
    ["ai-regulation Q22", "¿Qué países de LATAM tienen ley de inteligencia artificial aprobada versus en trámite?"],
    ["data residency Q42", "We're drafting a cloud policy for government data. Which LATAM countries have data-residency requirements that actually blocked or reshaped hyperscaler deals?"],
    ["empty", ""],
    ["whitespace", "   "],
  ];
  for (const [label, q] of negatives) {
    test(label, () => {
      expect(detectDfiIntent(q).dfi).toBe(false);
    });
  }
});

test("bounded input: a pathological turn is not scanned whole", () => {
  // The signal sits past the 2,000-char scan window, so it must NOT fire. This
  // pins the bound rather than merely documenting it.
  const q = `${"a".repeat(2_500)} capex`;
  expect(detectDfiIntent(q).dfi).toBe(false);
  // ...and the same signal inside the window does fire.
  expect(detectDfiIntent(`capex ${"a".repeat(2_500)}`).dfi).toBe(true);
});

test("pure: same input, same verdict", () => {
  const q = "Three bankable pilots under US$5M for the BID committee";
  expect(detectDfiIntent(q)).toEqual(detectDfiIntent(q));
});
