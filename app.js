pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const pdfInput = document.getElementById("pdfInput");
const btnExport = document.getElementById("btnExport");
const statusEl = document.getElementById("status");
const tbody = document.querySelector("#resultTable tbody");

let registrosExtraidos = [];

function extraerFechaInfoDeLineas(lineas) {
  for (let i = 0; i < lineas.length; i++) {
    const actual = lineas[i];
    if (/\bD[IÍ]A\b.*\bMES\b.*\bA[ÑN]O\b/i.test(actual)) {
      const siguiente = lineas[i + 1] || "";
      const matchValores = siguiente.match(/\b(\d{2})\s+(\d{2})\s+(\d{4})\b/);
      if (matchValores) {
        return `${matchValores[1]}/${matchValores[2]}/${matchValores[3]}`;
      }
    }

    const matchMismaLinea = actual.match(
      /\bD[IÍ]A\b.*\bMES\b.*\bA[ÑN]O\b.*?(\d{2})\s+(\d{2})\s+(\d{4})/i
    );
    if (matchMismaLinea) {
      return `${matchMismaLinea[1]}/${matchMismaLinea[2]}/${matchMismaLinea[3]}`;
    }
  }
  return "";
}

function parsearSegmentoDetalle(segmentoInicial) {
  let restante = segmentoInicial.replace(/^[.\s·•\-_]+(?=\d)/, "").trim();

  let anioSiaf = "";
  let nSiaf = "";

  // Caso A: Año separado seguido de N° SIAF (ej. "2024 14350 7035-...")
  let matchSiaf = restante.match(/^(20\d{2}|19\d{2})\s+(\d{4,12})\s+(.*)$/);
  if (matchSiaf) {
    anioSiaf = matchSiaf[1];
    nSiaf = matchSiaf[2];
    restante = matchSiaf[3].replace(/^[.\s·•\-_]+(?=\d)/, "").trim();
  } else {
    // Caso B: N° SIAF pegado al Año al final del bloque numérico (ej. "00000002024 7330-10-230-0016-00001 ...")
    const matchSiafPegado = restante.match(/^(\d{1,12})(20\d{2}|19\d{2})\s+(.*)$/);
    if (matchSiafPegado) {
      nSiaf = matchSiafPegado[1];
      anioSiaf = matchSiafPegado[2];
      restante = matchSiafPegado[3].replace(/^[.\s·•\-_]+(?=\d)/, "").trim();
    } else {
      // Caso C: N° SIAF separado seguido de Año (ej. "0000000 2024 7330-...")
      const matchSiafInvertido = restante.match(/^(\d{4,12})\s+(20\d{2}|19\d{2})\s+(.*)$/);
      if (matchSiafInvertido) {
        nSiaf = matchSiafInvertido[1];
        anioSiaf = matchSiafInvertido[2];
        restante = matchSiafInvertido[3].replace(/^[.\s·•\-_]+(?=\d)/, "").trim();
      }
    }
  }

  // Detectar NSG (código con guiones, ej. 7330-10-230-0016-00001 o 2310-77-325-0005-00005)
  let nsg = "";
  let cuerpo = "";
  const matchNsg = restante.match(/^[.\s·•]*(\d+(?:-\d+)+)\s*(.*)$/);
  if (matchNsg) {
    nsg = matchNsg[1];
    cuerpo = matchNsg[2].trim();
  } else {
    const matchNsgInterno = restante.match(/\b(\d{4}(?:-\d+){2,})\s+(.*)$/);
    if (matchNsgInterno) {
      nsg = matchNsgInterno[1];
      cuerpo = matchNsgInterno[2].trim();
    } else {
      cuerpo = restante;
    }
  }

  // Buscar todos los números con formato de precio y tomar el ÚLTIMO antes de Gran Unidad o del final
  let precio = "";
  let granUnidad = "";
  const coincidenciasPrecio = [
    ...cuerpo.matchAll(
      /(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})(?=\s+(?:\d{3,4}\s*-|[A-ZÁÉÍÓÚÑ]{2,})|\s*$)/g
    )
  ];

  if (coincidenciasPrecio.length > 0) {
    const ultimoMatch = coincidenciasPrecio[coincidenciasPrecio.length - 1];
    precio = ultimoMatch[1];
    granUnidad = cuerpo.slice(ultimoMatch.index + ultimoMatch[0].length).trim();
    cuerpo = cuerpo.slice(0, ultimoMatch.index).trim();
  }

  // Extraer CAUSAL si aparece en el cuerpo y dejarla fuera de DESCRIPCIÓN
  let causal = "";
  const patronesCausal = [
    /aceptaci[oó]n\s+de\s+donaci[oó]n/i,
    /saneamiento/i,
    /reproducci[oó]n/i,
    /adquisici[oó]n/i,
    /reposici[oó]n/i,
    /transferencia/i,
    /donaci[oó]n/i,
    /\balta\b/i
  ];

  for (const regexCausal of patronesCausal) {
    const matchC = cuerpo.match(regexCausal);
    if (matchC) {
      causal = matchC[0].trim();
      cuerpo = (
        cuerpo.slice(0, matchC.index) +
        " " +
        cuerpo.slice(matchC.index + matchC[0].length)
      )
        .replace(/\s+/g, " ")
        .trim();
      break;
    }
  }

  return {
    anioSiaf,
    nSiaf,
    nsg,
    descripcion: cuerpo,
    causal,
    precio,
    granUnidad
  };
}

pdfInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  statusEl.textContent = "Leyendo PDF...";
  tbody.innerHTML = "";
  registrosExtraidos = [];
  btnExport.disabled = true;

  try {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const paginasConLineas = [];
    let fechaInfoGlobal = "";

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Agrupar elementos por coordenada Y aproximada
      const filasMap = new Map();
      for (const item of textContent.items) {
        if (!item.str || !item.str.trim()) continue;
        const y = Math.round(item.transform[5]);
        const x = item.transform[4];

        let claveY = null;
        for (const existenteY of filasMap.keys()) {
          if (Math.abs(existenteY - y) <= 3) {
            claveY = existenteY;
            break;
          }
        }
        if (claveY === null) {
          claveY = y;
          filasMap.set(claveY, []);
        }
        filasMap.get(claveY).push({ x, str: item.str.trim() });
      }

      // Ordenar de arriba hacia abajo y de izquierda a derecha
      const ysOrdenados = Array.from(filasMap.keys()).sort((a, b) => b - a);
      const lineasPagina = [];
      for (const y of ysOrdenados) {
        const filaOrdenada = filasMap.get(y).sort((a, b) => a.x - b.x);
        const textoLinea = filaOrdenada
          .map((el) => el.str)
          .join(" ")
          .replace(/\u00A0/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        lineasPagina.push(textoLinea);
      }

      const fechaPagina = extraerFechaInfoDeLineas(lineasPagina);
      if (fechaPagina && !fechaInfoGlobal) {
        fechaInfoGlobal = fechaPagina;
      }

      paginasConLineas.push({
        lineas: lineasPagina,
        fechaInfo: fechaPagina
      });
    }

    const regexRegistroCompleto = /^(\d{6})\s+(\d{2}\/\d{2}\/\d{2,4})\s+(\S+)\s+(\S+)(?:\s+(.*))?$/;
    const regexRegistroSinCabecera =
      /^(?:[.\s·•\-_]*(?:\d{1,12}(?:20\d{2}|19\d{2})|(?:20\d{2}|19\d{2})\s+\d{4,12}|\d{4,12}\s+(?:20\d{2}|19\d{2}))\s+)?[.\s·•]*\d+(?:-\d+)+\s+/;

    for (const pagina of paginasConLineas) {
      const fechaInfoPagina = pagina.fechaInfo || fechaInfoGlobal;

      for (const linea of pagina.lineas) {
        const matchCompleto = linea.match(regexRegistroCompleto);

        if (matchCompleto) {
          const [, nAlta, fecha, tipoDoc, nDoc, resto = ""] = matchCompleto;
          const parsed = parsearSegmentoDetalle(resto);

          registrosExtraidos.push({
            "N° ALTA": nAlta,
            "FECHA": fecha,
            "TIPO DOC": tipoDoc,
            "N° DOC": nDoc,
            "AÑO SIAF": parsed.anioSiaf,
            "N° SIAF": parsed.nSiaf,
            "NSG": parsed.nsg,
            "DESCRIPCIÓN": parsed.descripcion,
            "CAUSAL": parsed.causal,
            "PRECIO": parsed.precio,
            "GRAN UNIDAD": parsed.granUnidad,
            "FECHA DE INFO": fechaInfoPagina
          });
        } else if (regexRegistroSinCabecera.test(linea)) {
          const parsed = parsearSegmentoDetalle(linea);

          registrosExtraidos.push({
            "N° ALTA": "",
            "FECHA": "",
            "TIPO DOC": "",
            "N° DOC": "",
            "AÑO SIAF": parsed.anioSiaf,
            "N° SIAF": parsed.nSiaf,
            "NSG": parsed.nsg,
            "DESCRIPCIÓN": parsed.descripcion,
            "CAUSAL": parsed.causal,
            "PRECIO": parsed.precio,
            "GRAN UNIDAD": parsed.granUnidad,
            "FECHA DE INFO": fechaInfoPagina
          });
        }
      }
    }

    renderizarTabla(registrosExtraidos);
    statusEl.textContent = `Se encontraron ${registrosExtraidos.length} registros.`;
    if (registrosExtraidos.length > 0) {
      btnExport.disabled = false;
    }
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Error al procesar el PDF. Verifica si es un PDF con texto seleccionable.";
  }
});

function renderizarTabla(datos) {
  tbody.innerHTML = "";
  for (const fila of datos) {
    const tr = document.createElement("tr");
    const columnas = [
      "N° ALTA",
      "FECHA",
      "TIPO DOC",
      "N° DOC",
      "AÑO SIAF",
      "N° SIAF",
      "NSG",
      "DESCRIPCIÓN",
      "CAUSAL",
      "PRECIO",
      "GRAN UNIDAD",
      "FECHA DE INFO"
    ];

    for (const col of columnas) {
      const td = document.createElement("td");
      td.textContent = fila[col];
      tr.appendChild(td);
    }

    tbody.appendChild(tr);
  }
}

btnExport.addEventListener("click", () => {
  if (!registrosExtraidos.length) return;
  const worksheet = XLSX.utils.json_to_sheet(registrosExtraidos);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Patrimonio");
  XLSX.writeFile(workbook, "control_patrimonial.xlsx");
});
