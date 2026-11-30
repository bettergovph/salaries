"""
Type3 font CharProcs-hash decoder for COA ROSA PDFs (specifically CY-2020 and CY-2021).

Those two PDFs embed Type3 fonts without /ToUnicode maps, causing pdfminer/pdfplumber
to emit (cid:N) or mis-mapped ASCII characters. Every glyph's CharProcs vector stream
hashes to one of 167 deterministic shapes shared across both PDFs.

Calling install_type3_decoder() patches pdfminer's PDFType3Font.__init__ so all
downstream pdfplumber calls (extract_text, extract_words, extract_tables) automatically
receive clean Unicode text.
"""

import hashlib
from pdfminer.pdffont import PDFType3Font
from pdfminer.pdftypes import resolve1

HASH_TO_CHAR = {
    "b6fc331a410f2aa4": "I",
    "2d6f879b08a7e9fb": "l",
    "43202ade76c285e4": "l",
    "443391a3c182baee": ".",
    "6db667b8b8dd0634": "I",
    "aae83522375ce6d6": ".",
    "7edf86bf70127cf8": "-",
    "65acdb245d53308d": "-",
    "b81a1681ff405a25": "/",
    "138ed58622f249b4": "/",
    "a1927eda65b0befe": "-",
    "763b7c35b2c53158": "/",
    "08bc9f5218cfb0e0": "L",
    "a1409185b4f17037": "L",
    "88d0a9fcc0a7d750": "V",
    "cf83e56a3cb44d95": "'",
    "b6477a156ad9f2f6": "'",
    "eb4d7c2dee1d288a": "T",
    "dbecc3cc0f6b4169": "T",
    "46b7a30d1d34c82b": "Y",
    "c951a04b83e79383": ":",
    "58dd5be957fcdb9a": "i",
    "469b4a0af48fc0de": "N",
    "471d8c27d64919e2": "i",
    "e94dd0d8fa97283b": "N",
    "55c40a051c6c4e97": "F",
    "fa541138084ca38f": "H",
    "4ec33d60cc6b5712": "Z",
    "772be4dad70a4c3b": "F",
    "7fc13fe928eb8b32": "A",
    "e59434e065bb5459": "X",
    "77cff2eb1872d0e6": "K",
    "0f46cd2627b1cbde": "k",
    "c35ac5b281d6cdf9": "K",
    "a8e156d3d8fb4106": "H",
    "0aa262fdafe45aef": "k",
    "a62004e692d3be92": "M",
    "2a047672e7d7afce": "E",
    "3fcc299a16bc8850": "E",
    "5a1598d72d897f45": "E",
    "f8fcd21cc1aa24f8": "W",
    "72f7e0ed2d499181": "v",
    "be85efa418e7e332": "V",
    "dc0d15fc4e2a462f": "w",
    "c8f93fcfd8abb44b": "1",
    "3bb3a2bf90fecc0b": "v",
    "8ab39a1a6b8f2d73": "Z",
    "16bdbf142a52ba67": "4",
    "607bc99e107ba78f": ",",
    "e702a41dc8f329bb": "Y",
    "9e7a073b65dca5b4": "4",
    "fd7ee02d7dc97202": "4",
    "52a119a09dabd33c": "1",
    "bba2ce05423c0790": "A",
    "880b345ba9b71223": "1",
    "774b3b8d9a045f42": ",",
    "5ec1538e3fd7fed1": "É",
    "88bc1493557ec886": "A",
    "71f96b8f2a38cd10": "z",
    "1649febbef1fd9e3": "É",
    "b713fdb85339866c": "M",
    "302b019bc94d4bb6": "x",
    "05691463cd40ff7f": "7",
    "292659c404cbf550": "w",
    "89f3b8e3a2a3bb07": "7",
    "b5bb45e4d7438145": ",",
    "74d04690c8ce7167": ";",
    "950efb92a0e7cd9f": "7",
    "3963acb043bfcfc9": "X",
    "7ec9f3ba940b9273": "r",
    "c94cd17c57e2e7e0": ";",
    "7be26831f4cbe9b5": ")",
    "9dc2934e5bea19a7": "r",
    "e35304de4f96a039": "(",
    "dbf996fd38bc5728": "M",
    "5aeb53a5cf58031b": "j",
    "9e0254f7cb9a5632": "W",
    "424291c2158608c3": "(",
    "d9f2d00c3d708f78": "J",
    "52cc8f65e654080d": ")",
    "1ad54e62805daafb": "f",
    "daab6c62145d69ea": "f",
    "e916e36405d86d76": "h",
    "874f693803bb7672": "*",
    "0287e0a5b0cd871e": "J",
    "856265af1116bc30": "n",
    "77d8eacfc03aec8e": "t",
    "d4ea8b378a22e968": "W",
    "8399f61452469c17": "n",
    "a007f82ea4a02e73": "U",
    "e073ad657f7f3918": "h",
    "e0327f58582d39c1": "t",
    "cd7889a58e36fb1a": "P",
    "1a684315f5db70c6": "u",
    "4bc046e821e7691d": "u",
    "7fddbcd580d71918": "y",
    "c963204c470e42ed": "*",
    "afea59d2e813f067": "P",
    "88d6fc61de4ded87": "Ñ",
    "3e88b9bf4a36030e": "U",
    "7bbe5cfa892726df": "C",
    "606b397c06f0460b": "5",
    "3793cbda415a4130": "c",
    "0107b032c444556a": "o",
    "603be484d636ae93": "d",
    "5e18e601f3dcc939": "b",
    "b97b3488e1b64f13": "e",
    "614360785866750d": "b",
    "d65533d9fec72645": "c",
    "83cdafd7275380f4": "5",
    "b81cc10b27286ac4": "D",
    "d29fc05c99a12d79": "D",
    "c1ee7d0467645b47": "q",
    "88224e91d93d1611": "2",
    "0cef8fa5f5482ad5": "o",
    "e6a5fd14a56e0539": "d",
    "928c4ecfdc77eb6b": "O",
    "3d7e744f61c4cdfa": "e",
    "7b3f00e97d3ae3bb": "p",
    "9f2ace7a1cb5f1e6": "q",
    "4a8da9908bf83e62": "2",
    "dcaee06a5588e35a": "Ñ",
    "3d4421c4aefd6286": "R",
    "c5493bf7e2357d01": "R",
    "9f7a52e8a7c663d0": "m",
    "7923c02bb84de045": "2",
    "96786f3328e41aa4": "G",
    "45312f4728c14350": "p",
    "4d2604b0fcaf739f": "0",
    "ab44595323c7d4ad": "0",
    "4aed0ae18cf001bf": "O",
    "9c924355bd2049bf": "R",
    "f0062f0b436fdfca": "C",
    "0d55e6d2ed9b953c": "m",
    "50bf94dc6a8c5429": "O",
    "b7bd9f1fc64e06e7": "0",
    "0726355b7bdc9565": "9",
    "0723f3dc96618299": "6",
    "a8919e72b44443d5": "5",
    "048915aff4043a37": "Q",
    "6564725cd11334ba": "s",
    "5eb6cb10af7f27f6": "ñ",
    "974ed9ba3aeb2f8b": "B",
    "5a3ad5bfd12d9a87": "G",
    "a3ca573a465f2823": "3",
    "ec7064bd54dbea59": "Q",
    "ca94aec7c03e3ba4": "3",
    "47ca36afcbb1e17f": "g",
    "6a37fdd1e3928395": "B",
    "ee68c6ea8f334bf2": "B",
    "4cc0ad0f7df1cd57": "6",
    "ae6fc4944a089062": "3",
    "3bc236d99f90dafc": "6",
    "035f6ecda79d481c": "S",
    "0fe60732a44b61a0": "g",
    "9e6721ba18147404": "9",
    "6ab2ec73f777ffbb": "9",
    "c7a5cb722d11ab35": "a",
    "ee96e8b7fa30b032": "s",
    "4ec25366de6cf158": "8",
    "ade05325a6ae1cab": "8",
    "64f9aaad1a98d9e6": "S",
    "14833d17050504c1": "&",
    "36709bf19181384d": "&",
    "3dbabc1f419603a6": "8",
    "20b58bf3294ffdc2": "a",
    "9ffd9fe51387afb6": "S"
}

_INSTALLED = False
_ORIG_TYPE3_INIT = PDFType3Font.__init__


def _patched_type3_init(self, rsrcmgr, spec):
    _ORIG_TYPE3_INIT(self, rsrcmgr, spec)
    cp = resolve1(spec.get("CharProcs", {}))
    enc = resolve1(spec.get("Encoding", {}))
    if isinstance(cp, dict) and isinstance(enc, dict) and "Differences" in enc:
        diffs = enc["Differences"]
        custom_map = {}
        code = 0
        matched = 0
        for item in diffs:
            if isinstance(item, int):
                code = item
            else:
                gname = str(item).lstrip("/").strip("'")
                if gname == ".notdef":
                    custom_map[code] = " "
                elif gname in cp:
                    st = resolve1(cp[gname])
                    data = st.get_data() if hasattr(st, "get_data") else b""
                    h = hashlib.sha256(data).hexdigest()[:16]
                    if h in HASH_TO_CHAR:
                        custom_map[code] = HASH_TO_CHAR[h]
                        matched += 1
                code += 1
        if matched > 0:
            self.cid2unicode = custom_map


def install_type3_decoder():
    """Idempotently install the Type3 CharProcs decoder into pdfminer."""
    global _INSTALLED
    if not _INSTALLED:
        PDFType3Font.__init__ = _patched_type3_init
        _INSTALLED = True
