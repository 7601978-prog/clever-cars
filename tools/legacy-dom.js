(function () {
  var e = window.Element && Element.prototype;
  if (e) {
    if (!e.matches) e.matches = e.webkitMatchesSelector || e.msMatchesSelector || function (selector) {
      var nodes = this.ownerDocument.querySelectorAll(selector);
      for (var i = 0; i < nodes.length; i++) if (nodes[i] === this) return true;
      return false;
    };
    if (!e.closest) e.closest = function (selector) {
      var node = this;
      while (node && node.nodeType === 1) {
        if (node.matches(selector)) return node;
        node = node.parentElement;
      }
      return null;
    };
    if (!e.remove) e.remove = function () { if (this.parentNode) this.parentNode.removeChild(this); };
  }
  if (window.NodeList && !NodeList.prototype.forEach) NodeList.prototype.forEach = Array.prototype.forEach;
  if (!window.CSS || !CSS.supports || !CSS.supports("display", "grid")) document.documentElement.className += " ft-legacy-layout";
}());
