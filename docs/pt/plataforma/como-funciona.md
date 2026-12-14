---
title: Como funciona
description: "O percurso técnico e visual de /como-funciona: como a Futuros captura, verifica, protege e publica dados, com dois percursos (dados públicos e dados contribuídos), um status declarado por etapa e laboratórios que executam a criptografia real no navegador."
---

# Como funciona

[futuros.xyz/como-funciona](https://futuros.xyz/como-funciona?lang=pt) é a página que mostramos a parceiros técnicos e institucionais para explicar, etapa por etapa, o que acontece com um dado desde que ele existe em uma agência (ou em uma instituição que o contribui) até aparecer como número citado. É pública, trilíngue e não exige credencial. Esta página documenta o que ela mostra e o que garante.

## Dois percursos, um corpus

```mermaid
flowchart LR
  subgraph A["A · Dados públicos"]
    A1["A1 Registro de fontes"] --> A2["A2 Ingestão"] --> A3["A3 Procedência"] --> A4["A4 Pré-cálculo e comportas"] --> A5["A5 Publicação"]
  end
  subgraph B["B · Dados contribuídos"]
    B1["B1 Consentimento"] --> B2["B2 Criptografia no cliente"] --> B3["B3 Pseudonimização"] --> B4["B4 Recibo"] --> B5["B5 Ledger e revogação"]
    B5 --> B6["B6 Sala limpa TEE"]
    B5 --> B7["B7 Computação na origem"]
    B5 --> B8["B8 Assinatura pública e ancoragem"]
  end
  A5 --> C["Corpus citado: UI, API, assistente"]
  B6 --> C
  B7 --> C
```

O percurso é escolhido com abas e fica no hash da URL (`#publicos` ou `#aportados`), assim um link compartilhado abre direto o percurso certo.

## O status de cada etapa

Cada etapa leva um selo que deve coincidir com o código na `main`. A fonte da verdade é `src/routes/como-funciona.content.ts`; se uma etapa muda de status, muda ali e nesta tabela no mesmo PR.

| Etapa | Status | O que significa hoje |
|---|---|---|
| A1–A5 | Em produção | O pipeline completo de dados públicos, descrito em [O pipeline de dados](./pipeline-de-datos) e [Procedência](./procedencia). |
| B1 Consentimento | Em produção | `validateContribution()` exige `consent: true`; a licença fixa a postura de corpus. Registra-se o compromisso, não o dataset. |
| B2 Criptografia no cliente | Próxima fase | Criptografia de envelope (AES-256-GCM + HPKE RFC 9180) especificada na [fase H](./procedencia-avanzada#fase-h-niveles-de-sensibilidad-y-cifrado-por-registro). Não construída. |
| B3 Pseudonimização | Em produção | `contributor_id` = SHA-256 com o sal secreto `TRUST_ID_SALT`; sem ele, a produção não emite recibos. |
| B4 Recibo | Em produção | `receipt_hash` SHA-256 sobre o corpo canônico; v2 adiciona HMAC-SHA256 do emissor quando `TRUST_RECEIPT_HMAC_KEY` existe. |
| B5 Ledger e revogação | Em produção | O código e o armazenamento compartilhado estão em produção: Redis KV, com os mesmos nomes de ambiente e a mesma precedência do limitador de taxa (`KV_REST_API_*` primeiro, depois `UPSTASH_REDIS_REST_*`; #1287). `GET /api/contribute` responde `configured: true`. O registro público está no ar e vazio (`count` 0, conferido em 2026-10-16). A página consulta isso ao vivo. |
| B6 Sala limpa TEE | Desenho | VM confidencial (AMD SEV-SNP / Intel TDX, GPU confidencial) com atestação remota, liberação de chave condicionada e saída só agregada com privacidade diferencial. |
| B7 Computação na origem | Desenho | Nó na infraestrutura do contribuinte que executa só manifestos assinados Ed25519; aprendizado federado com agregação segura. |
| B8 Assinatura pública e ancoragem | Desenho | Ed25519 sobre `receipt_hash` + log de Merkle RFC 6962 ancorado com RFC 3161 / OpenTimestamps ([fases C e D](./procedencia-avanzada#fase-d-log-de-transparencia-con-anclaje-externo)). |

As etapas em desenho nomeiam tecnologias candidatas com o maior detalhe técnico possível, mas nenhuma está construída nem contratada, e a página diz isso em cada uma. A página fecha com um bloco "O que não afirmamos hoje" e com a postura de soberania diante de raízes de confiança de hardware dos EUA.

## Duas camadas de leitura

Cada etapa mostra primeiro uma linha em linguagem simples e o fluxo "entra → sai". O botão **Ver detalhe técnico** (ou o interruptor **Modo técnico**, que abre todas) mostra a especificação, as notas, o modelo de ameaças em duas colunas (o que você pode verificar / o que não é possível) e as referências a esta documentação.

## Os laboratórios

Nada na página é simulação:

- **Rastreie um número (A3).** Pega um `citation_id` real, decompõe com `parseMultiId()`, resolve com `inferSourceKey()` / `deepLinkFor()` do registro de fontes e busca o registro publicado em `public/data/citations/<ISO3>.json`.
- **Recalcule um recibo (B3–B4).** Recalcula `contributor_id`, `salt_version`, `contribution_id`, o corpo canônico, `receipt_hash` e a assinatura v2 opcional com Web Crypto, no navegador, sem chamadas de rede. `src/lib/trust-receipt-web.ts` é um port de `server/trust/ledger.ts`, e `src/lib/trust-receipt-web.test.ts` exige paridade byte a byte com `makeReceipt()` para recibos v1 e v2: se o servidor muda o algoritmo, o build falha antes que a demo se desvie. Usa o sal **público** de desenvolvimento e declara isso: seus ids nunca coincidem com os de produção.
- **Verificador independente.** Aceita qualquer recibo, inclusive um real de [/contribuir](https://futuros.xyz/contribuir?lang=pt): remove `receipt_hash` e a assinatura, canonicaliza o resto e recalcula o SHA-256. Um botão altera um campo para mostrar que o hash deixa de conferir.
- **Visão do atacante.** Demonstra o ataque de dicionário contra um `contributor_id` calculado com o sal público, que é exatamente por que a produção exige `TRUST_ID_SALT` secreto.
- **Status do ledger (B5).** Lê `GET /api/contribute` e mostra se o armazenamento compartilhado está configurado.

Os números de cabeçalho (observações, registros de citação) são lidos ao vivo de `/api/v1/index.json` e linkam para esse arquivo.

## Relação com outras páginas

- A tese e a mecânica completa do recibo vivem em [Fundo Fiduciário de Dados](../pilares/fideicomiso-de-datos).
- A sequência criptográfica-alvo (fases C, D, G, H) vive em [Procedência: roteiro](./procedencia-avanzada); `/como-funciona` a apresenta, não a redefine. Se as duas divergirem, corrige-se a página, não o roteiro.
