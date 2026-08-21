import fs from'node:fs';
const s=fs.readFileSync(new URL('../server/index.js',import.meta.url),'utf8');
const v=fs.readFileSync(new URL('../vite.config.js',import.meta.url),'utf8');
const a=s.indexOf("app.get('/assets/:file'"),j=s.indexOf("app.use(express.json"),api=s.indexOf("app.use('/api',(req,res,next)=>");
const c=[
['assets before parsers',a>=0&&a<j],['assets before API guards',a>=0&&a<api],
['css MIME',s.includes("text/css; charset=utf-8")],['js MIME',s.includes("application/javascript; charset=utf-8")],
['path traversal guard',s.includes("file!==req.params.file")],['stable entry',v.includes("entryFileNames:'assets/app.js'")],
['stable chunks',v.includes("chunkFileNames:'assets/[name].js'")],['stable css',v.includes("return 'assets/app.css'")],
['production CSP report only',s.includes("reportOnly:true")],['Helmet remains enabled',s.includes("crossOriginResourcePolicy:{policy:'cross-origin'}")]
];let bad=false;for(const[n,ok]of c){console.log(`[compat] ${ok?'PASS':'FAIL'} ${n}`);if(!ok)bad=true}process.exit(bad?1:0);
