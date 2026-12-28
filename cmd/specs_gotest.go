package cmd

import (
	"bytes"
	"go/ast"
	"go/parser"
	"go/token"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

type goSource struct {
	source    []byte
	positions *token.FileSet
}

func (s goSource) offset(position token.Pos) int {
	return s.positions.PositionFor(position, false).Offset
}

func (s goSource) findLine(offset int) int {
	return 1 + bytes.Count(s.source[:offset], []byte("\n"))
}

func (s goSource) findLineOf(written ast.Node) int {
	return s.positions.PositionFor(written.Pos(), false).Line
}

func (s goSource) quote(written ast.Node) string {
	return string(s.source[s.offset(written.Pos()):s.offset(written.End())])
}

func (s goSource) readName(written ast.Expr) string {
	if literal, isLiteral := written.(*ast.BasicLit); isLiteral && literal.Kind == token.STRING {
		if text, err := strconv.Unquote(literal.Value); err == nil {
			return text
		}
	}
	return s.quote(written)
}

type goTestReader struct{}

func (goTestReader) readSuites(read specFile) ([]suite, error) {
	source := goSource{read.source, token.NewFileSet()}
	parsed, err := parser.ParseFile(source.positions, read.path, read.source, 0)
	if err != nil {
		return nil, err
	}
	tests := suite{name: parsed.Name.Name}
	for _, declared := range parsed.Decls {
		if function, isFunction := declared.(*ast.FuncDecl); isFunction && isGoTest(function) {
			test := suite{name: function.Name.Name, line: source.findLineOf(function)}
			tests.add(newGoTest(source, function).readSubtests(test, function.Body, nil))
		}
	}
	return []suite{tests}, nil
}

func isGoTest(function *ast.FuncDecl) bool {
	rest, isNamedTest := strings.CutPrefix(function.Name.Name, "Test")
	return isNamedTest && function.Recv == nil && !startsWithLower(rest)
}

func startsWithLower(text string) bool {
	return text != "" && unicode.IsLower([]rune(text)[0])
}

type goTest struct {
	goSource
	tables map[string]*ast.CompositeLit
}

func newGoTest(source goSource, function *ast.FuncDecl) goTest {
	test := goTest{source, map[string]*ast.CompositeLit{}}
	ast.Inspect(function.Body, func(node ast.Node) bool {
		switch declared := node.(type) {
		case *ast.AssignStmt:
			test.recordTables(declared.Lhs, declared.Rhs)
		case *ast.ValueSpec:
			var names []ast.Expr
			for _, name := range declared.Names {
				names = append(names, name)
			}
			test.recordTables(names, declared.Values)
		}
		return true
	})
	return test
}

func (t goTest) recordTables(names, values []ast.Expr) {
	for at, value := range values {
		if at >= len(names) {
			return
		}
		name, isName := names[at].(*ast.Ident)
		table, isTable := value.(*ast.CompositeLit)
		if isName && isTable {
			t.tables[name.Name] = table
		}
	}
}

func (t goTest) readSubtests(test suite, body *ast.BlockStmt, loops []*ast.RangeStmt) suite {
	ast.Inspect(body, func(node ast.Node) bool {
		if loop, isLoop := node.(*ast.RangeStmt); isLoop {
			test.addAll(t.readSubtests(suite{}, loop.Body, append(loops, loop)))
			return false
		}
		subtest, isSubtest := readGoSubtest(node)
		if isSubtest {
			for _, name := range t.listSubtestNames(subtest.name, loops) {
				test.add(t.readSubtests(suite{name: name, line: t.findLineOf(subtest.name)}, subtest.body, loops))
			}
		}
		return !isSubtest
	})
	return test
}

type goSubtest struct {
	name ast.Expr
	body *ast.BlockStmt
}

func readGoSubtest(node ast.Node) (goSubtest, bool) {
	call, isCall := node.(*ast.CallExpr)
	if !isCall || len(call.Args) != 2 {
		return goSubtest{}, false
	}
	method, isMethod := call.Fun.(*ast.SelectorExpr)
	function, isFunction := call.Args[1].(*ast.FuncLit)
	if !isMethod || method.Sel.Name != "Run" || !isFunction {
		return goSubtest{}, false
	}
	return goSubtest{name: call.Args[0], body: function.Body}, true
}

func (t goTest) listSubtestNames(name ast.Expr, loops []*ast.RangeStmt) []string {
	for _, loop := range loops {
		if names := t.listCaseNames(name, loop); len(names) > 0 {
			return names
		}
	}
	return []string{t.readName(name)}
}

func (t goTest) listCaseNames(name ast.Expr, loop *ast.RangeStmt) []string {
	table := t.findTable(loop.X)
	if field, isField := name.(*ast.SelectorExpr); isField && isSameName(field.X, loop.Value) {
		return t.listFieldOfCases(table, field.Sel.Name)
	}
	if isSameName(name, loop.Key) {
		return t.listKeysOfCases(table)
	}
	return nil
}

func (t goTest) findTable(looped ast.Expr) *ast.CompositeLit {
	if table, isTable := looped.(*ast.CompositeLit); isTable {
		return table
	}
	if name, isName := looped.(*ast.Ident); isName && t.tables[name.Name] != nil {
		return t.tables[name.Name]
	}
	return &ast.CompositeLit{}
}

func (t goTest) listKeysOfCases(table *ast.CompositeLit) []string {
	var names []string
	for _, each := range table.Elts {
		if keyed, isKeyed := each.(*ast.KeyValueExpr); isKeyed {
			names = append(names, t.readName(keyed.Key))
		}
	}
	return names
}

func (t goTest) listFieldOfCases(table *ast.CompositeLit, field string) []string {
	position := findGoFieldPosition(table, field)
	var names []string
	for _, each := range table.Elts {
		if eachCase, isCase := each.(*ast.CompositeLit); isCase {
			if value, found := findGoField(eachCase, field, position); found {
				names = append(names, t.readName(value))
			}
		}
	}
	return names
}

func findGoFieldPosition(table *ast.CompositeLit, field string) int {
	list, isList := table.Type.(*ast.ArrayType)
	if !isList {
		return -1
	}
	shape, isStruct := list.Elt.(*ast.StructType)
	if !isStruct {
		return -1
	}
	var names []string
	for _, declared := range shape.Fields.List {
		for _, name := range declared.Names {
			names = append(names, name.Name)
		}
	}
	return slices.Index(names, field)
}

func findGoField(eachCase *ast.CompositeLit, field string, position int) (ast.Expr, bool) {
	for at, each := range eachCase.Elts {
		keyed, isKeyed := each.(*ast.KeyValueExpr)
		if isKeyed && isSameName(keyed.Key, &ast.Ident{Name: field}) {
			return keyed.Value, true
		}
		if !isKeyed && at == position {
			return each, true
		}
	}
	return nil, false
}

func isSameName(one, other ast.Expr) bool {
	first, isFirstName := one.(*ast.Ident)
	second, isSecondName := other.(*ast.Ident)
	return isFirstName && isSecondName && first.Name == second.Name
}
