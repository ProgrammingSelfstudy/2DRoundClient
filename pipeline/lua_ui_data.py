"""Read literal configuration tables from recovered Lua without executing application code."""
import ast
import re
from pathlib import Path


class Literal:
    def __init__(self, source):
        self.tokens = re.findall(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|-?\d+(?:\.\d+)?|[A-Za-z_]\w*|[{}=,;\[\]]', source)
        self.i = 0

    def take(self):
        t = self.tokens[self.i]
        self.i += 1
        return t

    def value(self):
        t = self.take()
        if t == "{":
            values, keyed = [], {}
            while self.tokens[self.i] != "}":
                if self.tokens[self.i] == "[":
                    self.take()
                    key = self.value()
                    assert self.take() == "]"
                    assert self.take() == "="
                    keyed[str(key)] = self.value()
                elif self.i + 1 < len(self.tokens) and self.tokens[self.i + 1] == "=":
                    key = self.take()
                    self.take()
                    keyed[key] = self.value()
                else:
                    values.append(self.value())
                if self.tokens[self.i] in (",", ";"):
                    self.take()
            self.take()
            if keyed:
                for i, v in enumerate(values, 1):
                    keyed[str(i)] = v
                return keyed
            return values
        if t[0] in "\"'":
            return ast.literal_eval(t)
        if t in ("true", "false", "nil"):
            return {"true": True, "false": False, "nil": None}[t]
        return float(t) if "." in t else int(t)


def table(path, name):
    source = Path(path).read_text()
    match = re.search(re.escape(name) + r"\s*=\s*\{", source)
    if not match:
        raise ValueError(f"Missing Lua table {name}: {path}")
    return Literal(source[match.end() - 1:]).value()
