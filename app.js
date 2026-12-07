pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const pdfInput = document.getElementById("pdfInput");
const btnExport = document.getElementById("btnExport");
const statusEl = document.getElementById("status");
const tbody = document.querySelector("#resultTable tbody");

let registrosExtraidos = [];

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
    const lineasTexto = [];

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
      for (const y of ysOrdenados) {
        const filaOrdenada = filasMap.get(y).sort((a, b) => a.x - b.x);
        const textoLinea = filaOrdenada.map((el) => el.str).join(" ");
        lineasTexto.push(textoLinea);
      }
    }

    // Filtrar líneas que parezcan registros (ej. inician con 6 dígitos de N° Alta y fecha dd/mm/aa)
   const regexRegistro = /^(\d{6})\s+(\d{2}\/\d{2}\/\d{2})\s+(\S+)\s+(\d+)\s+(.*)$/;

for (const linea of lineasTexto) {
  const match = linea.match(regexRegistro);
  if (match) {
    const [, nAlta, fecha, tipoDoc, nDoc, resto] = match;
    const parsed = parsearRestoFila(resto);

    registrosExtraidos.push({
      "N° ALTA": nAlta,
      "Fecha": fecha,
      "Tipo Doc.": tipoDoc,
      "N° Doc.": nDoc,
      "Año SIAF": "",
      "N° SIAF": "",
      "NSG": parsed.nsg,
      "DESCRIPCIÓN": parsed.descripcion,
      "Serie": parsed.serie,
      "Marca": parsed.marca,
      "Modelo": parsed.modelo,
      "Motor": parsed.motor,
      "CAUSAL": parsed.causal,
      "PRECIO": parsed.precio,
      "Gran Unidad": parsed.granUnidad
    });
  }
}

function parsearRestoFila(texto) {
  let restante = texto.trim();

  // 1. Extraer NSG (código con guiones al inicio, ej. 7010-10-010-0322-00016)
  let nsg = "";
  const matchNsg = restante.match(/^(\d+(?:-\d+)+)\s+(.*)$/);
  if (matchNsg) {
    nsg = matchNsg[1];
    restante = matchNsg[2].trim();
  }

  // 2. Extraer PRECIO y GRAN UNIDAD al final (ej. 3,686.04 0790 - COSALE)
  let precio = "";
  let granUnidad = "";
  const matchFinal = restante.match(/([\d,]+\.\d{2})\s+(.+)$/);
  if (matchFinal) {
    precio = matchFinal[1];
    granUnidad = matchFinal[2].trim();
    restante = restante.slice(0, matchFinal.index).trim();
  }

  // 3. Extraer CAUSAL conocida si aparece antes del precio
  let causal = "";
  const causalesConocidas = [
    "Aceptación de Donación",
    "Adquisición",
    "Reposición",
    "Transferencia",
    "Alta"
  ];
  for (const c of causalesConocidas) {
    const idx = restante.toLowerCase().lastIndexOf(c.toLowerCase());
    if (idx !== -1) {
      causal = restante.slice(idx, idx + c.length).trim();
      restante = restante.slice(0, idx).trim();
      break;
    }
  }

  return {
    nsg,
    descripcion: restante,
    serie: "",
    marca: "",
    modelo: "",
    motor: "",
    causal,
    precio,
    granUnidad
  };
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
    Object.values(fila).forEach((valor) => {
      const td = document.createElement("td");
      td.textContent = valor;
      tr.appendChild(td);
    });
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
