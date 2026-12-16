package jvmsemantics;

import org.teavm.ast.Expr;
import org.teavm.ast.VariableExpr;
import org.teavm.backend.javascript.rendering.Precedence;
import org.teavm.backend.javascript.spi.InjectedBy;
import org.teavm.backend.javascript.spi.Injector;
import org.teavm.backend.javascript.spi.InjectorContext;
import org.teavm.interop.NoSideEffects;
import org.teavm.model.MethodReference;

/**
 * Parentheses in the JavaScript build. TeaVM 0.15.0 writes {@code a * (b * c)} as {@code a * b * c},
 * and {@code a + (b - c)} as {@code a + b - c}: it takes + and * as associative, which floating point
 * is not, so the result can move in its last bit. {@link JvmSemanticsPlugin} passes such an operand
 * through {@code group}, which is written as the operand in parentheses: no call, no arithmetic. Only
 * the JavaScript build uses it; WASM-GC keeps the order on its stack.
 */
final class JsGrouping {

    private JsGrouping() {
    }

    @InjectedBy(Parentheses.class)
    @NoSideEffects
    static native double group(double v);

    @InjectedBy(Parentheses.class)
    @NoSideEffects
    static native float group(float v);

    /** Writes the argument in parentheses, a lone variable without. TeaVM creates it by reflection. */
    public static final class Parentheses implements Injector {
        @Override
        public void generate(InjectorContext context, MethodReference method) {
            Expr operand = context.getArgument(0);
            if (operand instanceof VariableExpr) {
                context.writeExpr(operand);
                return;
            }
            context.getWriter().append('(');
            context.writeExpr(operand, Precedence.min());
            context.getWriter().append(')');
        }
    }
}
