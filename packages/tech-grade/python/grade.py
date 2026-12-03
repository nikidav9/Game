"""Small interpreter for the SkillTools Python lab language, not general Python."""
import ast
import copy
import json
import math
import operator
import re
import secrets
import sys

MAX_SOURCE = 8192
MAX_REQUEST = 65536
MAX_STEPS = 35000
MAX_NODES = 800
MAX_DEPTH = 32
MAX_ITEMS = 512
MAX_TEXT = 2048
MAX_INT = 10 ** 12
MAX_OUTPUT = 800
MAX_CALL_DEPTH = 12

IDENTIFIER = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,48}\Z")
METHODS = frozenset(("append", "extend", "count", "get", "keys", "values", "items",
                     "setdefault", "fromkeys", "add", "discard", "upper", "lower", "strip", "startswith", "endswith"))
BUILTINS = frozenset(("range", "len", "enumerate", "min", "max", "sum", "abs", "list",
                      "tuple", "set", "dict", "sorted", "int", "float", "str", "bool", "zip", "all", "any", "print"))
ERRORS = {
    "KeyError": KeyError, "IndexError": IndexError, "TypeError": TypeError,
    "ValueError": ValueError, "ZeroDivisionError": ZeroDivisionError, "ArithmeticError": ArithmeticError,
    "RuntimeError": RuntimeError, "Exception": Exception, "AssertionError": AssertionError,
}
ALLOWED = frozenset((
    ast.Module, ast.FunctionDef, ast.arguments, ast.arg, ast.Return, ast.Pass, ast.Assign, ast.AnnAssign,
    ast.AugAssign, ast.If, ast.For, ast.While, ast.Expr, ast.Break, ast.Continue, ast.Try, ast.ExceptHandler,
    ast.Raise, ast.Assert, ast.Constant, ast.Name, ast.Load, ast.Store,
    ast.BinOp, ast.UnaryOp, ast.BoolOp, ast.Compare, ast.IfExp, ast.Call, ast.keyword, ast.Attribute,
    ast.Subscript, ast.Slice, ast.List, ast.Tuple, ast.Set, ast.Dict, ast.ListComp, ast.SetComp,
    ast.DictComp, ast.GeneratorExp, ast.comprehension,
    ast.Add, ast.Sub, ast.Mult, ast.Div, ast.FloorDiv, ast.Mod, ast.Pow,
    ast.UAdd, ast.USub, ast.Not, ast.And, ast.Or, ast.Eq, ast.NotEq, ast.Lt, ast.LtE, ast.Gt, ast.GtE,
    ast.In, ast.NotIn, ast.Is, ast.IsNot,
))
CMP = {
    ast.Eq: operator.eq, ast.NotEq: operator.ne, ast.Lt: operator.lt, ast.LtE: operator.le,
    ast.Gt: operator.gt, ast.GtE: operator.ge, ast.In: lambda a, b: a in b,
    ast.NotIn: lambda a, b: a not in b, ast.Is: operator.is_, ast.IsNot: operator.is_not,
}
NUMERIC = (int, float)
COLLECTIONS = (tuple, list, set, dict, range)
TERM = {
    "totals": ("total", 2),
    "orders": ("unique_orders", 1),
    "modules": ("delivery_state", 1),
    "tests": ("remaining_count", 2),
    "performance": ("index_orders", 1),
}


class LabError(Exception):
    """Policy/limit error; learner's try statements cannot catch these."""


class ReturnFlow(BaseException):
    def __init__(self, value):
        self.value = value


class BreakFlow(BaseException):
    pass


class ContinueFlow(BaseException):
    pass


def fail(message):
    raise LabError(message)


def safe_name(name):
    if not IDENTIFIER.fullmatch(name):
        fail("Используйте обычные имена переменных и функций.")


def safe_key(key):
    if type(key) not in (int, float, str, bool, type(None)):
        fail("Ключ словаря и элемент множества должны быть простыми значениями.")


def bounded(value):
    kind = type(value)
    if kind is int and abs(value) > MAX_INT:
        fail("Число вышло за учебный диапазон.")
    if kind is float and (not math.isfinite(value) or abs(value) > MAX_INT):
        fail("Число вышло за учебный диапазон.")
    if kind is str and len(value) > MAX_TEXT:
        fail("Текст превысил допустимый размер.")
    if kind in COLLECTIONS and len(value) > MAX_ITEMS:
        fail("Коллекция превысила допустимый размер.")
    if kind not in (int, float, bool, str, type(None), *COLLECTIONS, slice):
        fail("Этот тип значения не поддерживается.")
    return value


def validate(root):
    count = 0
    queue = [(root, 0)]
    while queue:
        node, depth = queue.pop()
        count += 1
        if count > MAX_NODES or depth > MAX_DEPTH:
            fail("Код слишком длинный или глубоко вложенный. Разбейте его на простые шаги.")
        if type(node) not in ALLOWED:
            fail("В этой лаборатории доступно учебное подмножество Python, без импортов, классов и внешних ресурсов.")
        if isinstance(node, ast.Name):
            safe_name(node.id)
        elif isinstance(node, ast.arg):
            safe_name(node.arg)
        elif isinstance(node, ast.FunctionDef):
            safe_name(node.name)
            args = node.args
            if (node.decorator_list or args.vararg or args.kwarg or args.kwonlyargs or args.posonlyargs or args.defaults
                    or len(args.args) > 8):
                fail("Определяйте функции с простыми позиционными параметрами.")
        elif isinstance(node, ast.Attribute) and node.attr not in METHODS:
            fail("Этот атрибут недоступен. Используйте обычные операции с коллекциями.")
        elif isinstance(node, ast.Constant):
            bounded(node.value)
        elif isinstance(node, ast.comprehension) and node.is_async:
            fail("Асинхронный код здесь недоступен.")
        elif isinstance(node, ast.ExceptHandler) and node.name is not None:
            fail("Используйте обработчик без привязки объекта исключения: except ValueError.")
        queue.extend((child, depth + 1) for child in ast.iter_child_nodes(node))
    names = set()
    for stmt in root.body:
        if isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Constant) and isinstance(stmt.value.value, str):
            continue
        if not isinstance(stmt, ast.FunctionDef) or stmt.name in names or stmt.name in BUILTINS | ERRORS.keys():
            fail("Верхний уровень программы должен содержать только определения функций и комментарии.")
        names.add(stmt.name)
    return {stmt.name: stmt for stmt in root.body if isinstance(stmt, ast.FunctionDef)}


class Machine:
    def __init__(self, functions):
        self.functions = functions
        self.steps = MAX_STEPS
        self.depth = 0
        self.printed = 0

    def step(self, amount=1):
        self.steps -= amount
        if self.steps < 0:
            fail("Превышен лимит операций. Проверьте условие цикла или выберите более быстрый алгоритм.")

    def iterator(self, value):
        if type(value) not in (*COLLECTIONS, str):
            raise TypeError
        if len(value) > MAX_ITEMS:
            fail("Слишком много элементов для перебора.")
        return iter(value)

    def verify_tree(self, value, depth=0):
        self.step()
        if depth > MAX_DEPTH:
            fail("Слишком глубокая или циклическая структура данных.")
        bounded(value)
        if isinstance(value, dict):
            for key, child in value.items():
                safe_key(key)
                self.verify_tree(child, depth + 1)
        elif isinstance(value, (list, tuple, set)):
            for child in value:
                self.verify_tree(child, depth + 1)
        elif type(value) not in (str, int, float, bool, type(None)):
            fail("Результат должен представлять обычные данные.")
        return value

    def representation(self, value):
        self.verify_tree(value)
        if type(value) in (str, int, float, bool, type(None)):
            return bounded(str(value))
        text = repr(value)
        return bounded(text)

    def assign(self, node, value, env):
        self.step()
        value = bounded(value)
        if isinstance(node, ast.Name):
            env[node.id] = value
        elif isinstance(node, (ast.List, ast.Tuple)):
            if not isinstance(value, (tuple, list, range)) or len(node.elts) != len(value):
                raise ValueError
            for child, item in zip(node.elts, value):
                self.assign(child, item, env)
        elif isinstance(node, ast.Subscript):
            collection = self.expr(node.value, env)
            index = self.expr(node.slice, env)
            if type(collection) is dict:
                safe_key(index)
                if len(collection) == MAX_ITEMS and index not in collection:
                    fail("Словарь превысил допустимый размер.")
                collection[index] = value
            elif type(collection) is list and type(index) is int:
                collection[index] = value
            else:
                fail("Изменять можно элементы списка по индексу и значения словаря по ключу.")
        else:
            fail("Этот способ присваивания недоступен.")

    def operation(self, op, left, right):
        mode = type(op)
        if mode is ast.Add and type(left) is type(right) and type(left) in (str, list, tuple):
            if len(left) + len(right) > (MAX_TEXT if type(left) is str else MAX_ITEMS):
                fail("Результат сложения слишком большой.")
            return left + right
        if mode is ast.Mult and (type(left) in (str, list, tuple) or type(right) in (str, list, tuple)):
            seq, count = (left, right) if type(left) in (str, list, tuple) else (right, left)
            if type(count) is not int:
                raise TypeError
            if len(seq) * max(0, count) > (MAX_TEXT if type(seq) is str else MAX_ITEMS):
                fail("Результат повторения слишком большой.")
            return bounded(seq * count) if seq and count > 0 else seq[:0]
        if type(left) not in NUMERIC or type(right) not in NUMERIC:
            raise TypeError
        if mode is ast.Pow:
            if abs(right) > 16:
                fail("Степень вышла за учебный диапазон.")
            return bounded(left ** right)
        op_func = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
                   ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod}.get(mode)
        if op_func is None:
            fail("Эта операция недоступна.")
        return bounded(op_func(left, right))

    def comprehension(self, node, env):
        result = []
        if len(node.generators) > 3:
            fail("Используйте не больше трёх циклов внутри генератора.")

        def walk(idx):
            self.step()
            if idx == len(node.generators):
                if len(result) >= MAX_ITEMS:
                    fail("Результат выражения слишком большой.")
                if isinstance(node, ast.DictComp):
                    key = self.expr(node.key, env)
                    safe_key(key)
                    result.append((key, self.expr(node.value, env)))
                else:
                    value = self.expr(node.elt, env)
                    if isinstance(node, ast.SetComp):
                        safe_key(value)
                    result.append(value)
                return
            part = node.generators[idx]
            for item in self.iterator(self.expr(part.iter, env)):
                self.step()
                self.assign(part.target, item, env)
                if all(self.expr(cond, env) for cond in part.ifs):
                    walk(idx + 1)

        env = dict(env)
        walk(0)
        if isinstance(node, ast.DictComp):
            return dict(result)
        if isinstance(node, ast.SetComp):
            return set(result)
        return result

    def expr(self, node, env):
        self.step()
        if isinstance(node, ast.Constant):
            return node.value
        if isinstance(node, ast.Name):
            if node.id not in env:
                fail("Неизвестная переменная: " + node.id + ".")
            return env[node.id]
        if isinstance(node, (ast.List, ast.Tuple, ast.Set)):
            values = [self.expr(item, env) for item in node.elts]
            if isinstance(node, ast.Set):
                for value in values:
                    safe_key(value)
                return bounded(set(values))
            return bounded(tuple(values) if isinstance(node, ast.Tuple) else values)
        if isinstance(node, ast.Dict):
            result = {}
            for k, v in zip(node.keys, node.values):
                if k is None:
                    fail("В словарях указывайте пары ключ: значение.")
                key = self.expr(k, env)
                safe_key(key)
                result[key] = self.expr(v, env)
            return bounded(result)
        if isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            return self.comprehension(node, env)
        if isinstance(node, ast.BinOp):
            return self.operation(node.op, self.expr(node.left, env), self.expr(node.right, env))
        if isinstance(node, ast.UnaryOp):
            value = self.expr(node.operand, env)
            if isinstance(node.op, ast.Not):
                return not value
            if type(value) not in NUMERIC:
                raise TypeError
            return bounded(-value if isinstance(node.op, ast.USub) else value)
        if isinstance(node, ast.IfExp):
            return self.expr(node.body if self.expr(node.test, env) else node.orelse, env)
        if isinstance(node, ast.BoolOp):
            value = None
            for item in node.values:
                value = self.expr(item, env)
                if isinstance(node.op, ast.And) and not value or isinstance(node.op, ast.Or) and value:
                    return value
            return value
        if isinstance(node, ast.Compare):
            left = self.expr(node.left, env)
            for op, item in zip(node.ops, node.comparators):
                right = self.expr(item, env)
                self.verify_tree(left) if type(left) in (list, dict, set, tuple) else None
                if type(right) in (list, dict, set, tuple) and not isinstance(op, (ast.In, ast.NotIn)):
                    self.verify_tree(right)
                if isinstance(op, (ast.In, ast.NotIn)):
                    if type(right) not in (*COLLECTIONS, str):
                        raise TypeError
                    if type(right) in (list, tuple) and type(left) in (list, tuple, dict, set):
                        self.verify_tree(right)
                    if type(right) in (list, tuple, str):
                        self.step(len(right))
                if not CMP[type(op)](left, right):
                    return False
                left = right
            return True
        if isinstance(node, ast.Slice):
            pieces = [self.expr(part, env) if part is not None else None
                      for part in (node.lower, node.upper, node.step)]
            if any(type(part) not in (int, type(None)) for part in pieces):
                raise TypeError
            return slice(*pieces)
        if isinstance(node, ast.Subscript):
            value = self.expr(node.value, env)
            item = self.expr(node.slice, env)
            if type(value) is dict:
                safe_key(item)
            elif type(value) not in (list, tuple, str, range) or type(item) not in (int, slice):
                raise TypeError
            return bounded(value[item])
        if isinstance(node, ast.Call):
            args = [self.expr(arg, env) for arg in node.args]
            keys = {}
            for keyword in node.keywords:
                if keyword.arg is None or keyword.arg in keys:
                    fail("Распаковка аргументов недоступна.")
                keys[keyword.arg] = self.expr(keyword.value, env)
            if isinstance(node.func, ast.Name):
                if node.func.id in self.functions:
                    if keys:
                        fail("Передавайте аргументы своим функциям по порядку.")
                    return self.function(node.func.id, args)
                if node.func.id in BUILTINS:
                    return self.builtin(node.func.id, args, keys)
            if isinstance(node.func, ast.Attribute):
                if keys:
                    fail("Используйте позиционные аргументы методов.")
                if isinstance(node.func.value, ast.Name) and node.func.value.id == "dict" and node.func.attr == "fromkeys":
                    if len(args) not in (1, 2):
                        raise TypeError
                    value = args[1] if len(args) == 2 else None
                    result = {}
                    for key in self.iterator(args[0]):
                        self.step()
                        safe_key(key)
                        result[key] = value
                    return result
                return self.method(self.expr(node.func.value, env), node.func.attr, args)
            fail("Вызов функции недоступен.")
        fail("Это выражение недоступно в учебном режиме.")

    def method(self, owner, name, args):
        cls = type(owner)
        length = len(args)
        if cls is list and name == "append" and length == 1:
            if len(owner) >= MAX_ITEMS:
                fail("Список превысил допустимый размер.")
            owner.append(args[0])
            return None
        if cls is list and name == "extend" and length == 1:
            other = list(self.iterator(args[0]))
            if len(owner) + len(other) > MAX_ITEMS:
                fail("Список превысил допустимый размер.")
            self.step(len(other))
            owner.extend(other)
            return None
        if cls in (list, tuple) and name == "count" and length == 1:
            self.verify_tree(owner)
            self.verify_tree(args[0])
            self.step(len(owner))
            return owner.count(args[0])
        if cls is dict and name in ("get", "setdefault") and length in (1, 2):
            safe_key(args[0])
            if name == "setdefault" and len(owner) >= MAX_ITEMS and args[0] not in owner:
                fail("Словарь превысил допустимый размер.")
            default = args[1] if length == 2 else None
            return owner.get(args[0], default) if name == "get" else owner.setdefault(args[0], default)
        if cls is dict and name in ("keys", "values", "items") and length == 0:
            self.step(len(owner))
            return list({"keys": owner.keys, "values": owner.values, "items": owner.items}[name]())
        if cls is set and name in ("add", "discard") and length == 1:
            safe_key(args[0])
            if name == "add":
                if len(owner) >= MAX_ITEMS and args[0] not in owner:
                    fail("Множество превысило допустимый размер.")
                owner.add(args[0])
            else:
                owner.discard(args[0])
            return None
        if cls is str and name in ("upper", "lower", "strip") and length == 0:
            return bounded({"upper": owner.upper, "lower": owner.lower, "strip": owner.strip}[name]())
        if cls is str and name in ("startswith", "endswith") and length == 1 and type(args[0]) is str:
            return (owner.startswith if name == "startswith" else owner.endswith)(args[0])
        fail("Метод недоступен для этого типа или числа аргументов.")

    def builtin(self, name, args, keys):
        length = len(args)
        if keys and name not in ("sorted", "print"):
            fail("Передавайте аргументы по порядку.")
        if name == "range" and length in (1, 2, 3) and all(type(value) is int for value in args):
            return bounded(range(*args))
        if name == "len" and length == 1 and type(args[0]) in (*COLLECTIONS, str):
            return len(args[0])
        if name == "enumerate" and length in (1, 2):
            start = args[1] if length == 2 else 0
            if type(start) is not int:
                raise TypeError
            values = list(self.iterator(args[0]))
            self.step(len(values))
            return [(bounded(i), value) for i, value in enumerate(values, start)]
        if name == "zip" and 1 <= length <= 6:
            values = list(zip(*(self.iterator(value) for value in args)))
            self.step(len(values))
            return values
        if name in ("list", "tuple", "set", "dict") and length in (0, 1):
            arg = args[0] if args else ()
            values = list(self.iterator(arg))
            self.step(len(values))
            if name == "list":
                return values
            if name == "tuple":
                return tuple(values)
            if name == "set":
                for value in values:
                    safe_key(value)
                return set(values)
            if type(arg) is dict:
                return dict(arg)
            result = {}
            for pair in values:
                if type(pair) not in (list, tuple) or len(pair) != 2:
                    raise ValueError
                key, value = pair
                safe_key(key)
                result[key] = value
            return result
        if name in ("sum", "all", "any", "sorted", "min", "max") and length:
            if length != 1 and name not in ("min", "max"):
                raise TypeError
            values = list(self.iterator(args[0])) if length == 1 else args
            self.step(len(values) * (4 if name == "sorted" else 1))
            if name in ("all", "any"):
                return (all if name == "all" else any)(values)
            if name == "sum":
                total = 0
                for item in values:
                    if type(item) not in NUMERIC:
                        raise TypeError
                    total = bounded(total + item)
                return total
            if not all(type(value) in (str, *NUMERIC) for value in values):
                fail("Сравнивайте или сортируйте только обычные числа и строки.")
            if name == "sorted" and set(keys) <= {"reverse"} and type(keys.get("reverse", False)) is bool:
                return sorted(values, reverse=keys.get("reverse", False))
            if name in ("min", "max"):
                return (min if name == "min" else max)(values)
        if name in ("int", "float", "str", "bool", "abs") and length == 1:
            value = args[0]
            if name == "bool":
                return bool(value)
            if name == "str":
                return self.representation(value)
            if name == "abs" and type(value) in NUMERIC:
                return bounded(abs(value))
            if name in ("int", "float") and type(value) in (str, bool, *NUMERIC):
                return bounded((int if name == "int" else float)(value))
        if name == "print" and length <= 8 and set(keys) <= {"sep", "end"}:
            sep, end = keys.get("sep", " "), keys.get("end", "\n")
            if type(sep) is not str or type(end) is not str:
                raise TypeError
            self.printed += sum(len(self.representation(value)) for value in args) + max(0, length - 1) * len(sep) + len(end)
            if self.printed > MAX_OUTPUT:
                fail("Слишком большой объём вывода. Оставьте только нужные сообщения.")
            return None
        fail("Проверьте тип и число аргументов функции " + name + ".")

    def except_types(self, expr):
        if expr is None:
            return (KeyError, IndexError, TypeError, ValueError, ArithmeticError, AssertionError, RuntimeError)
        types = expr.elts if isinstance(expr, ast.Tuple) else (expr,)
        if not all(isinstance(item, ast.Name) and item.id in ERRORS for item in types):
            fail("Используйте обычный тип исключения, например ValueError.")
        return tuple(ERRORS[item.id] for item in types)

    def block(self, statements, env, loop=False):
        for statement in statements:
            self.statement(statement, env, loop)

    def statement(self, stmt, env, loop):
        self.step()
        if isinstance(stmt, ast.Pass):
            return
        if isinstance(stmt, ast.Return):
            raise ReturnFlow(None if stmt.value is None else self.expr(stmt.value, env))
        if isinstance(stmt, ast.Expr):
            self.expr(stmt.value, env)
        elif isinstance(stmt, ast.Assign):
            value = self.expr(stmt.value, env)
            for target in stmt.targets:
                self.assign(target, value, env)
        elif isinstance(stmt, ast.AnnAssign):
            if stmt.value is not None:
                self.assign(stmt.target, self.expr(stmt.value, env), env)
        elif isinstance(stmt, ast.AugAssign):
            self.assign(stmt.target, self.operation(stmt.op, self.expr(stmt.target, env), self.expr(stmt.value, env)), env)
        elif isinstance(stmt, ast.If):
            self.block(stmt.body if self.expr(stmt.test, env) else stmt.orelse, env, loop)
        elif isinstance(stmt, (ast.For, ast.While)):
            if isinstance(stmt, ast.For):
                values = self.iterator(self.expr(stmt.iter, env))
            else:
                values = iter(lambda: not self.expr(stmt.test, env), True)
            for value in values:
                self.step()
                if isinstance(stmt, ast.For):
                    self.assign(stmt.target, value, env)
                try:
                    self.block(stmt.body, env, True)
                except BreakFlow:
                    break
                except ContinueFlow:
                    continue
            else:
                self.block(stmt.orelse, env, loop)
        elif isinstance(stmt, ast.Break):
            if not loop:
                fail("break доступен только внутри цикла.")
            raise BreakFlow()
        elif isinstance(stmt, ast.Continue):
            if not loop:
                fail("continue доступен только внутри цикла.")
            raise ContinueFlow()
        elif isinstance(stmt, ast.Assert):
            if not self.expr(stmt.test, env):
                raise AssertionError
        elif isinstance(stmt, ast.Raise):
            expr = stmt.exc
            kind = expr.func if isinstance(expr, ast.Call) else expr
            if stmt.cause or not isinstance(kind, ast.Name) or kind.id not in ERRORS:
                fail("Можно явно вызвать встроенное исключение, например ValueError.")
            if isinstance(expr, ast.Call):
                if len(expr.args) > 1 or expr.keywords:
                    fail("Исключение принимает только одно сообщение.")
                for arg in expr.args:
                    self.expr(arg, env)
            raise (RuntimeError if kind.id == "Exception" else ERRORS[kind.id])()
        elif isinstance(stmt, ast.Try):
            # Interpret only ordinary, value-level exceptions as catchable lesson events.
            # LabError and interpreter flow signals always remain separate.
            try:
                try:
                    self.block(stmt.body, env, loop)
                except (KeyError, IndexError, TypeError, ValueError, ArithmeticError, AssertionError, RuntimeError) as error:
                    for handler in stmt.handlers:
                        if isinstance(error, self.except_types(handler.type)):
                            self.block(handler.body, env, loop)
                            break
                    else:
                        raise
                else:
                    self.block(stmt.orelse, env, loop)
            finally:
                self.block(stmt.finalbody, env, loop)
        else:
            fail("Эта инструкция недоступна внутри учебной функции.")

    def function(self, name, args):
        node = self.functions[name]
        if len(node.args.args) != len(args):
            fail("Число аргументов функции не совпадает с заданием.")
        self.depth += 1
        if self.depth > MAX_CALL_DEPTH:
            fail("Слишком много вложенных вызовов функций.")
        try:
            self.step()
            env = dict(zip((value.arg for value in node.args.args), args))
            self.block(node.body, env)
        except ReturnFlow as result:
            return result.value
        finally:
            self.depth -= 1
        return None


def public_cases(chapter):
    return {
        "totals": [([12550, 2], 25100), ([8000, 0], 0)],
        "orders": [([["o17", "o19", "o17"]], ["o17", "o19"])],
        "modules": [([{"status": 503}], "retry"), ([{"status": 200}], "scheduled")],
        "tests": [([3, 3], 0), ([4, 0], 4)],
        "performance": [([["o17", "o19"]], {"o17": 0, "o19": 1})],
    }[chapter]


def generated_cases(chapter):
    rng = secrets.SystemRandom()
    label = lambda: f"order-{rng.randrange(10 ** 6, 10 ** 10)}"
    if chapter == "totals":
        left = rng.randrange(10_000_000, 10_100_000)
        right = rng.randrange(1, 65)
        return [([left, right], left * right), ([0, right], 0), ([left, 1], left)]
    if chapter == "orders":
        first, second, third = ("order-" + str(value) for value in rng.sample(range(10 ** 6, 10 ** 10), 3))
        return [([[]], []), ([[third, first, third, second, first]], list(dict.fromkeys((third, first, third, second, first)))), ([[first]], [first])]
    if chapter == "modules":
        return [([{"status": value, "attempt": rng.randrange(1, 11)}], "scheduled" if 200 <= value < 300 else "retry")
                for value in (rng.randrange(201, 300), rng.randrange(500, 503), rng.randrange(504, 600))]
    if chapter == "tests":
        count = rng.randrange(2, 101)
        returned = rng.randrange(1, count)
        return [([0, 0], 0), ([count, returned], count - returned), ([count, count], 0)]
    ids = list(dict.fromkeys(label() for _ in range(310)))
    rng.shuffle(ids)
    return [([[]], {}), ([ids], {key: i for i, key in enumerate(ids)})]


def match(result, expected):
    if type(result) is not type(expected):
        return False
    if isinstance(expected, dict):
        return result.keys() == expected.keys() and all(match(result[key], value) for key, value in expected.items())
    if isinstance(expected, list):
        return len(result) == len(expected) and all(match(value, key) for value, key in zip(result, expected))
    return result == expected


def answer(passed, message):
    return {"passed": passed, "message": message}


def grade(chapter, source):
    if not isinstance(chapter, str) or chapter not in TERM:
        return answer(False, "Это задание не использует проверку Python.")
    if not isinstance(source, str) or not source.strip() or len(source.encode("utf-8", "replace")) > MAX_SOURCE:
        return answer(False, "Введите от 1 до 8192 байт кода.")
    try:
        try:
            root = ast.parse(source, filename="<лаборатория>", mode="exec")
        except (SyntaxError, ValueError, RecursionError):
            return answer(False, "Не удалось разобрать Python. Проверьте синтаксис, двоеточия и отступы.")
        functions = validate(root)
        name, arity = TERM[chapter]
        if name not in functions or len(functions[name].args.args) != arity:
            return answer(False, f"Сохраните функцию {name} с числом параметров из задания.")
        examples = public_cases(chapter)
        for i, (args, expected) in enumerate(examples + generated_cases(chapter)):
            machine = Machine(functions)
            result = machine.verify_tree(machine.function(name, copy.deepcopy(args)))
            if not match(result, expected):
                if i < len(examples):
                    return answer(False, f"Результат не совпал в учебном примере №{i + 1}. Проверьте возвращаемое значение и его тип.")
                return answer(False, "Учебные примеры пройдены, но не все дополнительные случаи. Проверьте граничные значения и общий алгоритм.")
        return answer(True, "Код прошёл учебные примеры и дополнительные проверки.")
    except LabError as error:
        return answer(False, str(error))
    except (TypeError, ValueError, KeyError, IndexError, ArithmeticError, AssertionError, RuntimeError):
        return answer(False, "Функция остановилась с ошибкой. Проверьте типы, индексы, деление и граничные значения.")


def main():
    try:
        raw = sys.stdin.buffer.read(MAX_REQUEST + 1)
        if len(raw) > MAX_REQUEST:
            result = answer(False, "Запрос слишком большой.")
        else:
            payload = json.loads(raw)
            result = grade(payload.get("chapterId"), payload.get("source")) if type(payload) is dict else answer(False, "Неверный формат отправки.")
    except (ValueError, RecursionError):
        result = answer(False, "Неверный формат отправки.")
    print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
