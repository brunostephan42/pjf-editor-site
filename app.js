/* PJF Editor - site (roda no celular). Conversa só com o "carteiro" (Apps Script). */
(function () {
  "use strict";
  var app = document.getElementById("app");
  var MAX_CHARS = 32;             // igual a legenda_max_caracteres do config.json
  var timer = null;
  var NOMES_STATUS = {
    na_fila: "Na fila", transcrevendo: "Transcrevendo", revisar: "Revisar",
    aprovado: "Na fila do vídeo", renderizando: "Gerando vídeo", pronto: "Pronto",
    erro: "Erro", expirado: "Expirado"
  };

  /* ---------- conversa com o carteiro ---------- */
  function get(params) {
    var q = new URLSearchParams(params).toString();
    return fetch(PJF.CARTEIRO + "?" + q).then(lerResposta);
  }
  function post(dados) {
    dados.codigo = localStorage.getItem("pjf_codigo") || "";
    // text/plain evita a "pré-consulta" de CORS, que o Apps Script não aceita
    return fetch(PJF.CARTEIRO, { method: "POST", body: JSON.stringify(dados),
      headers: { "Content-Type": "text/plain;charset=utf-8" } }).then(lerResposta);
  }
  function lerResposta(r) {
    return r.json().then(function (j) {
      if (j.erro) throw new Error(j.erro);
      return j;
    });
  }

  /* ---------- utilidades ---------- */
  function usar(id) {
    app.innerHTML = "";
    app.appendChild(document.getElementById(id).content.cloneNode(true));
  }
  function $(sel) { return app.querySelector(sel); }
  function tempo(s) {
    s = Math.floor(s);
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }
  function parar() { if (timer) clearTimeout(timer); timer = null; }

  /* ---------- telas ---------- */
  function rota() {
    parar();
    var m = location.hash.match(/^#\/p\/([\w-]+)/);
    if (!localStorage.getItem("pjf_codigo")) return telaCodigo();
    if (m) return telaPedido(m[1]);
    telaInicio();
  }

  function telaCodigo() {
    usar("t-codigo");
    $("#f-codigo").onsubmit = function (e) {
      e.preventDefault();
      var b = e.target.querySelector("button"), erro = $("#erro-codigo");
      erro.hidden = true;
      b.disabled = true; b.textContent = "Conferindo…";
      localStorage.setItem("pjf_codigo", e.target.codigo.value.trim());
      post({ acao: "entrar" }).then(rota).catch(function (err) {
        localStorage.removeItem("pjf_codigo");
        erro.textContent = /código da equipe/i.test(err.message)
          ? "Código errado. Confira e tente de novo." : "Sem conexão (" + err.message + ").";
        erro.hidden = false;
        b.disabled = false; b.textContent = "Entrar";
      });
    };
  }

  function telaInicio() {
    usar("t-inicio");
    app.querySelectorAll("[data-conta]").forEach(function (el) { el.textContent = PJF.CONTA; });
    $("#f-envio").onsubmit = function (e) {
      e.preventDefault();
      var f = e.target, b = $("#b-enviar"), erro = $("#erro-envio");
      erro.hidden = true;
      b.disabled = true; b.textContent = "Conferindo o link…";
      post({ acao: "criar", link: f.link.value.trim(), formato: f.formato.value })
        .then(function (r) { location.hash = "#/p/" + r.id; })
        .catch(function (err) {
          if (/código da equipe/i.test(err.message)) localStorage.removeItem("pjf_codigo");
          erro.textContent = err.message; erro.hidden = false;
          b.disabled = false; b.textContent = "Enviar";
        });
    };
    get({ acao: "lista" }).then(function (lista) {
      var ul = $("#lista");
      if (!ul) return;
      ul.innerHTML = lista.length ? "" : '<li class="vazio">Nenhum pedido ainda.</li>';
      lista.forEach(function (p) {
        var li = document.createElement("li");
        li.innerHTML = '<a><span class="nome"></span><span class="selo"></span></a>';
        li.querySelector("a").href = "#/p/" + p.id;
        li.querySelector(".nome").textContent = p.nome_arquivo || p.id;
        var selo = li.querySelector(".selo");
        selo.textContent = NOMES_STATUS[p.status] || p.status;
        selo.classList.add(p.status);
        ul.appendChild(li);
      });
    }).catch(function () {
      var ul = $("#lista");
      if (ul) ul.innerHTML = '<li class="vazio">Não consegui carregar a lista.</li>';
    });
  }

  function telaPedido(id) {
    usar("t-pedido");
    var revisaoMontada = false;

    function atualizar() {
      get({ acao: "status", id: id }).then(function (p) {
        if (location.hash.indexOf(id) < 0) return;
        $("#p-nome").textContent = p.nome_arquivo || "Pedido";
        marcarEtapas(p.status);
        var andamento = ["na_fila", "transcrevendo", "aprovado", "renderizando"].indexOf(p.status) >= 0;
        $("#p-andamento").hidden = !andamento;
        $("#p-barra").style.width = (p.status === "na_fila" || p.status === "aprovado" ? 3 : p.progresso) + "%";
        $("#p-msg").textContent = p.mensagem || "";
        $("#p-pronto").hidden = p.status !== "pronto";
        if (p.status === "pronto") {
          $("#p-baixar").href = p.link_baixar;
          $("#p-ver").href = p.link_ver;
        }
        var erro = $("#p-erro");
        erro.hidden = p.status !== "erro" && p.status !== "expirado";
        erro.textContent = p.mensagem || "";
        if (p.status === "revisar" && !revisaoMontada) {
          revisaoMontada = true;
          montarRevisao(p);
        }
        if (p.status !== "revisar") $("#revisao").hidden = true;
        if (andamento) timer = setTimeout(atualizar, 4000);
      }).catch(function (err) {
        $("#p-msg").textContent = "Sem conexão (" + err.message + "). Tentando de novo…";
        timer = setTimeout(atualizar, 8000);
      });
    }
    atualizar();

    function marcarEtapas(status) {
      var ordem = ["na_fila", "transcrevendo", "revisar", "renderizando", "pronto"];
      var atual = { aprovado: "renderizando" }[status] || status;
      var i = ordem.indexOf(atual);
      app.querySelectorAll("#etapas li").forEach(function (li, j) {
        li.className = j < i || atual === "pronto" ? "feita" : j === i ? "atual" : "";
      });
    }

    function montarRevisao(p) {
      var chave = "pjf_rascunho_" + id;
      var rascunho = JSON.parse(localStorage.getItem(chave) || "{}");
      var ol = $("#frases");
      $("#revisao").hidden = false;
      $("#r-video").src = "https://drive.google.com/file/d/" + p.arquivo_id + "/preview";

      p.legendas.forEach(function (l, i) {
        var li = document.createElement("li");
        li.innerHTML = '<span class="tempo"></span><div class="texto" contenteditable="true" ' +
          'spellcheck="true" lang="pt-BR" enterkeyhint="done"></div>';
        li.querySelector(".tempo").textContent = tempo(l.ini);
        var t = li.querySelector(".texto");
        t.textContent = rascunho[i] !== undefined ? rascunho[i] : l.texto;
        function marcar() {
          var v = t.textContent.trim();
          li.classList.toggle("editada", v !== l.texto && v !== "");
          li.classList.toggle("apagada", v === "");
          li.classList.toggle("longa", v.length > MAX_CHARS + 6);
        }
        t.addEventListener("input", function () {
          rascunho[i] = t.textContent.trim();
          localStorage.setItem(chave, JSON.stringify(rascunho));
          marcar(); contar();
        });
        t.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); t.blur(); }
        });
        t.addEventListener("paste", function (e) {  // cola só texto puro
          e.preventDefault();
          document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text"));
        });
        marcar();
        ol.appendChild(li);
      });

      function contar() {
        var n = app.querySelectorAll(".frases li.editada, .frases li.apagada").length;
        $("#r-contagem").textContent = p.legendas.length + " frases" +
          (n ? " · " + n + (n === 1 ? " corrigida" : " corrigidas") : "");
      }
      contar();

      $("#b-aprovar").onclick = function () {
        var b = this;
        if (!confirm("Aprovar a legenda e gerar o vídeo?")) return;
        var legendas = p.legendas.map(function (l, i) {
          var li = ol.children[i];
          return { ini: l.ini, fim: l.fim, texto: li.querySelector(".texto").textContent.replace(/\s+/g, " ").trim() };
        });
        b.disabled = true; b.textContent = "Enviando…";
        post({ acao: "aprovar", id: id, legendas: legendas }).then(function () {
          localStorage.removeItem(chave);
          $("#revisao").hidden = true;
          atualizar();
        }).catch(function (err) {
          alert("Não deu certo: " + err.message);
          b.disabled = false; b.textContent = "Aprovar e gerar vídeo";
        });
      };
    }
  }

  window.addEventListener("hashchange", rota);
  rota();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
