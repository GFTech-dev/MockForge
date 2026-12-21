// Limpeza das imagens antigas de um serviço no GHCR (ação servico-limpeza-imagens). Roda no workflow agendado
// limpeza-imagens.yml do serviço com o GITHUB_TOKEN do repositório: o repositório que publica o pacote pelo Actions
// recebe o papel de admin nele, que é o que o DELETE pede.
//
// O Pilar grava a configuração na variável PILAR_LIMPEZA_IMAGENS do repositório: modo, dias de retenção e as tags em
// uso (ambientes, Freights que ainda podem ser promovidos, histórico de produção para rollback e releases). Nunca saem:
// uma tag dessa lista, uma versão publicada (X.Y.Z), as N imagens mais recentes de cada canal (dev, rc) e o que mudou
// há menos de N dias. Assinatura e atestado do cosign (sha256-<digest>.sig/.att) saem junto com a imagem.
// A versão apagada fica 30 dias restaurável no GitHub (configurações do pacote, "Manage versions", "Deleted").
"use strict";

const DIA_MS = 86_400_000;
/** Configuração mais velha que isso: o Pilar parou de publicar (a lista de tags em uso pode estar velha), só simula. */
const VALIDADE_HORAS = 72;
/** Teto por execução: uma configuração errada não apaga o registro inteiro de uma vez. */
const MAX_APAGAR = 200;
const DIAS_PERMITIDOS = [30, 60, 90];

const ANEXO = /^sha256-([0-9a-f]{64})(?:\.(?:sig|att|sbom))?$/;
const FINAL = /^v?\d+\.\d+\.\d+$/;
const RC = /^\d+\.\d+\.\d+-rc\.\d+$/;
const DEV = /^dev-[0-9a-f]+$/;

/** Lê PILAR_LIMPEZA_IMAGENS. Sem ela, ou com algo inválido, a limpeza fica desligada (nunca apaga por engano). */
function lerConfig(texto, agora) {
  if (!texto || !texto.trim()) {
    return { modo: "desligado", motivo: "o Pilar ainda não publicou PILAR_LIMPEZA_IMAGENS neste repositório" };
  }

  let bruta;
  try {
    bruta = JSON.parse(texto);
  } catch {
    return { modo: "desligado", motivo: "PILAR_LIMPEZA_IMAGENS não é um JSON válido" };
  }

  if (bruta.modo === "desligado") {
    return { modo: "desligado", motivo: "desligada no Pilar para este serviço" };
  }

  if (!["simular", "apagar"].includes(bruta.modo) || !DIAS_PERMITIDOS.includes(bruta.dias)) {
    return { modo: "desligado", motivo: `configuração inesperada (modo ${bruta.modo}, ${bruta.dias} dias)` };
  }

  const cfg = {
    modo: bruta.modo,
    dias: bruta.dias,
    recentes: Number.isInteger(bruta.recentes) && bruta.recentes >= 1 ? bruta.recentes : 5,
    manter: new Set(Array.isArray(bruta.manter) ? bruta.manter.filter((t) => typeof t === "string") : []),
    geradoEm: bruta.geradoEm,
  };

  const gerado = Date.parse(bruta.geradoEm ?? "");
  if (Number.isNaN(gerado) || agora - gerado > VALIDADE_HORAS * 3_600_000) {
    cfg.aviso = `A configuração é de ${bruta.geradoEm ?? "data desconhecida"} (mais de ${VALIDADE_HORAS} h): só simula até o Pilar publicar de novo.`;
    cfg.modo = "simular";
  }

  return cfg;
}

function canal(tags) {
  if (tags.some((t) => RC.test(t))) return "rc";
  if (tags.some((t) => DEV.test(t))) return "dev";
  return "outras";
}

/** Data em que a versão mudou por último (uma tag nova também conta). */
function quando(versao) {
  return Date.parse(versao.updated_at ?? versao.created_at);
}

/**
 * Decide, para cada versão de um pacote, se apaga ou mantém e por quê. Função pura: o teste chama direto.
 * @param versoes resposta da API (id, name = digest, created_at, updated_at, metadata.container.tags)
 */
function planejar(versoes, cfg, agora) {
  const limite = agora - cfg.dias * DIA_MS;
  const imagens = [];
  const anexos = [];
  for (const versao of versoes) {
    const tags = versao.metadata?.container?.tags ?? [];
    const anexo = tags.length > 0 && tags.every((t) => ANEXO.test(t)) ? `sha256:${ANEXO.exec(tags[0])[1]}` : null;
    (anexo ? anexos : imagens).push({ versao, tags, anexo });
  }

  // As N mais recentes de cada canal ficam: cobre o app que não foi remontado no último push em develop (a tag em uso
  // dele é antiga, e o Pilar só conhece a do app que mudou).
  const recentes = new Set();
  const porCanal = new Map();
  for (const item of imagens.filter((i) => i.tags.length > 0)) {
    const nome = canal(item.tags);
    porCanal.set(nome, [...(porCanal.get(nome) ?? []), item]);
  }
  for (const lista of porCanal.values()) {
    lista.sort((a, b) => quando(b.versao) - quando(a.versao));
    lista.slice(0, cfg.recentes).forEach((i) => recentes.add(i.versao.id));
  }

  const decisoes = imagens.map(({ versao, tags }) => {
    let motivo = null;
    if (tags.some((t) => cfg.manter.has(t))) motivo = "em uso";
    else if (tags.some((t) => FINAL.test(t))) motivo = "versão publicada";
    else if (recentes.has(versao.id)) motivo = `entre as ${cfg.recentes} mais recentes`;
    else if (quando(versao) >= limite) motivo = `mudou há menos de ${cfg.dias} dias`;
    return { versao, tags, apagar: motivo === null, motivo: motivo ?? `sem uso há mais de ${cfg.dias} dias` };
  });

  const apagadas = new Set(decisoes.filter((d) => d.apagar).map((d) => d.versao.name));
  const existentes = new Set(imagens.map((i) => i.versao.name));
  for (const { versao, tags, anexo } of anexos) {
    const orfao = !existentes.has(anexo);
    const apagar = apagadas.has(anexo) || (orfao && quando(versao) < limite);
    decisoes.push({
      versao,
      tags,
      apagar,
      motivo: apagar ? (orfao ? "anexo de imagem que não existe mais" : "anexo de imagem apagada") : "anexo de imagem mantida",
    });
  }

  return decisoes;
}

/** Ponto de entrada da ação (actions/github-script): lista, decide, apaga (ou só relata) e escreve o resumo do job. */
async function executar({ github, core, env, agora = Date.now() }) {
  const cfg = lerConfig(env.CONFIG, agora);
  if (cfg.modo === "desligado") {
    core.notice(`Limpeza de imagens desligada: ${cfg.motivo}.`);
    return;
  }
  if (cfg.aviso) core.warning(cfg.aviso);

  // ghcr.io/<org>/<serviço>: cada app publica <serviço>-<app>.
  const [, org, base] = (env.IMAGE_NAME ?? "").split("/");
  if (!org || !base) throw new Error(`image-name inválido: ${env.IMAGE_NAME} (esperado ghcr.io/<org>/<serviço>)`);

  const simulando = cfg.modo === "simular";
  const linhas = [];
  let apagadas = 0;
  let mantidas = 0;
  let noTeto = false;
  for (const app of (env.APPS ?? "").split(/\s+/).filter(Boolean)) {
    const pacote = `${base}-${app}`;
    let versoes;
    try {
      versoes = await github.paginate(github.rest.packages.getAllPackageVersionsForPackageOwnedByOrg, {
        package_type: "container",
        package_name: pacote,
        org,
        state: "active",
        per_page: 100,
      });
    } catch (erro) {
      if (erro.status === 404) {
        core.info(`${pacote}: o pacote não existe (o app ainda não publicou imagem).`);
        continue;
      }
      throw erro;
    }

    for (const decisao of planejar(versoes, cfg, agora)) {
      if (!decisao.apagar) {
        mantidas++;
        continue;
      }
      if (apagadas >= MAX_APAGAR) {
        if (!noTeto) core.warning(`Parou em ${MAX_APAGAR} versões nesta execução; o resto sai na próxima.`);
        noTeto = true;
        break;
      }
      if (!simulando) {
        await github.rest.packages.deletePackageVersionForOrg({
          package_type: "container",
          package_name: pacote,
          org,
          package_version_id: decisao.versao.id,
        });
      }
      apagadas++;
      linhas.push([pacote, decisao.tags.join(", ") || "(sem tag)", decisao.versao.updated_at ?? decisao.versao.created_at, decisao.motivo]);
    }
  }

  const verbo = simulando ? "seriam apagadas" : "apagadas";
  core.info(`${apagadas} versão(ões) ${verbo}, ${mantidas} mantida(s). Retenção: ${cfg.dias} dias.`);
  await core.summary
    .addHeading(simulando ? "Limpeza de imagens (simulação)" : "Limpeza de imagens", 2)
    .addRaw(
      `${apagadas} versão(ões) ${verbo} e ${mantidas} mantida(s), com retenção de ${cfg.dias} dias.` +
        (simulando ? " Nada foi apagado: o modo é simular." : " Dá para restaurar cada uma por 30 dias nas configurações do pacote."),
      true,
    )
    .addTable([
      [
        { data: "Pacote", header: true },
        { data: "Tags", header: true },
        { data: "Última mudança", header: true },
        { data: "Motivo", header: true },
      ],
      ...linhas,
    ])
    .write();
}

module.exports = { lerConfig, planejar, executar, MAX_APAGAR };
